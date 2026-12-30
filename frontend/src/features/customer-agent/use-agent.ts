import { useEffect, useState, useRef } from "react";
import { channel, type Attempt, type Outcome, type Post } from "./transport";
import { epoch, invalidateAgent, watchSession } from "./session";
import { openWish, type WishReply } from "./wishlist-contract";
import type { Reply } from "./contract";
import type { OrderAnswer } from "./order-contract";
import { start, time } from "./routes";
import {
  clearShoppingHistory,
  loadShoppingHistory,
  saveShoppingHistory,
  type HistoryTurn,
} from "./history";

export type Client = { post: Post; id: () => string; valid: () => boolean };
export function useSession(post: Post, id: () => string) {
  const [session, set] = useState(() => ({ key: 0, lost: false }));
  const guard = useRef({ generation: 0, login: epoch() });
  useEffect(
    () =>
      watchSession((lost) => {
        guard.current.login = epoch();
        set({ key: ++guard.current.generation, lost });
      }),
    [guard],
  );
  return {
    ...session,
    client: {
      post,
      id,
      valid: () => guard.current.generation === session.key && guard.current.login === epoch(),
    },
  };
}
function notice({ code, status }: Outcome) {
  if (status === 202) return "Yêu cầu vẫn đang được xử lý. Vui lòng đợi rồi gửi lại.";
  if (status === 429) return "Quá nhiều yêu cầu. Vui lòng đợi rồi thử lại.";
  if (status === 409) {
    if (code === "ALREADY_CONFIRMED") return "Đã xác nhận trước đó. Không thể hủy.";
    if (code === "CANCELLED") return "Nháp đã bị hủy.";
    return code === "REQUEST_CONFLICT"
      ? "Nội dung đã thay đổi với cùng mã yêu cầu. Vui lòng bắt đầu lại."
      : "Lượt này đã thay đổi. Vui lòng bắt đầu lại.";
  }
  if (status === 410) return "Nháp đã hết hạn. Vui lòng chọn lại.";
  if (status === 403 || status === 428)
    return "Không thể xác nhận phiên. Vui lòng cho phép cookie hoặc mở tìm kiếm.";
  if (status === 404) return "Lựa chọn không còn hiệu lực. Hãy xem lại danh sách.";
  if ([400, 413, 415].includes(status)) return "Vui lòng sửa nội dung trước khi gửi.";
  if (status === 503 && code === "AGENT_DISABLED") return "Trợ lý hiện chưa khả dụng.";
  return "Chưa xác minh được kết quả.";
}
type Final = Exclude<NonNullable<Outcome["result"]>, { kind: "processing" }>;
function useLane(client: Client, onResult: (data: Final) => void, onError?: (o: Outcome) => void) {
  const [lane] = useState(() => channel(client.post, client.valid));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState<Attempt>();
  const [disabled, disable] = useState(false);
  const [until, wait] = useState(0);
  const guard = useRef(0);
  useEffect(
    () => () => {
      guard.current++;
      lane.cancel();
    },
    [lane, guard],
  );
  useEffect(() => {
    if (!until) return;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      const left = until - Date.now();
      if (left <= 0) wait(0);
      else timer = setTimeout(check, Math.min(left, 2147483647));
    };
    timer = setTimeout(check, Math.max(0, Math.min(until - Date.now(), 2147483647)));
    return () => clearTimeout(timer);
  }, [until]);
  function reset(drain = false) {
    guard.current++;
    lane.cancel(drain);
    setBusy(false);
    setRetry(undefined);
    setError("");
    wait(0);
  }
  function submit(req: Attempt, before?: () => void) {
    if (
      disabled ||
      busy ||
      lane.busy() ||
      until > Date.now() ||
      !client.valid() ||
      (retry && retry !== req)
    )
      return;
    const seq = ++guard.current;
    before?.();
    setBusy(true);
    setError("");
    setRetry(undefined);
    void lane.send(req).then((o) => {
      if (!o || guard.current !== seq || !client.valid()) return;
      if (o.status === 401) {
        invalidateAgent();
        return;
      }
      setBusy(false);
      if (o.result && o.result.kind !== "processing") {
        onResult(o.result);
        return;
      }
      if ((o.status === 503 && o.code === "AGENT_DISABLED") || o.status === 403) disable(true);
      if (o.retry) {
        setRetry(req);
        if (o.wait) wait(Date.now() + o.wait);
      }
      setError(notice(o));
      onError?.(o);
    });
  }
  return {
    busy,
    error,
    disabled,
    retry,
    waiting: !!until,
    again: () => {
      if (retry) submit(retry);
    },
    submit,
    reset,
  };
}
type Timed = { expiresAt: string };
function useDeadline(at: number | undefined, reset: () => void) {
  useEffect(() => {
    if (at === undefined) return;
    const timer = setTimeout(reset, Math.max(0, at - Date.now()));
    return () => clearTimeout(timer);
  }, [at, reset]);
}
const deadline = (item?: Timed) => (item ? Date.parse(item.expiresAt) : undefined);
export function useShopping(client: Client, persist = false) {
  const [saving, setSaving] = useState(false);
  const [value, setValue] = useState("");
  const [reply, setReply] = useState<Reply>();
  const [question, setQuestion] = useState("");
  const [history, setHistory] = useState<HistoryTurn[]>([]);
  const [restored, setRestored] = useState(!persist);
  const scope = useRef(epoch());
  useEffect(() => {
    if (!persist) return;
    let active = true;
    // Restore after hydration and before allowing sends; never overwrite saved turns with initial [].
    queueMicrotask(() => {
      if (!active) return;
      if (scope.current !== epoch()) {
        setRestored(true);
        return;
      }
      const saved = loadShoppingHistory(scope.current);
      setHistory(saved.history);
      setReply(saved.reply);
      setQuestion(saved.reply ? saved.history.at(-1)!.question : "");
      setRestored(true);
    });
    return () => {
      active = false;
    };
  }, [persist]);
  useEffect(() => {
    if (persist && restored && client.valid() && scope.current === epoch())
      saveShoppingHistory(scope.current, history, reply);
  }, [client, history, persist, reply, restored]);
  const pendingLabel = useRef("");
  const lane = useLane(
    client,
    (r) => {
      setReply(r as Reply);
      const entry = {
        id: (r as Reply).requestId,
        question: pendingLabel.current,
        reply: r as Reply,
      };
      setHistory((old) => (old.some((x) => x.id === entry.id) ? old : [...old.slice(-19), entry]));
    },
    (o) => {
      if (!o.retry) setReply(undefined);
    },
  );
  function reset() {
    if (persist && client.valid() && scope.current === epoch()) clearShoppingHistory();
    lane.reset(true);
    setSaving(false);
    setReply(undefined);
    setQuestion("");
    setValue("");
    pendingLabel.current = "";
    setHistory([]);
  }
  function expire() {
    lane.reset(true);
    setSaving(false);
    setReply(undefined);
    setQuestion("");
    pendingLabel.current = "";
  }
  useDeadline(deadline(reply), persist ? expire : reset);
  function send(label: string, choiceId?: string) {
    const message = label.trim();
    if (
      !restored ||
      !message ||
      saving ||
      (choiceId && !reply?.choices.some((c) => c.id === choiceId))
    )
      return;
    lane.submit(
      {
        path: "public/chat",
        until: deadline(reply),
        body: {
          requestId: client.id(),
          ...(reply ? { threadId: reply.threadId, version: reply.version } : {}),
          ...(choiceId ? { choiceId } : { message }),
        },
      },
      () => {
        setValue("");
        pendingLabel.current = message;
        setQuestion(message);
      },
    );
  }
  return { ...lane, send, reset, saving, setSaving, value, setValue, reply, question, history };
}
export type Card = Exclude<OrderAnswer, { kind: "processing" }>;
export function useOrders(client: Client) {
  const [card, setCard] = useState<Card>();
  const [expires, setExpires] = useState<number>();
  const lane = useLane(client, (r) => {
    setCard(r as Card);
    setExpires(deadline(r as Card));
  });
  useDeadline(expires, () => {
    lane.reset();
    setCard(undefined);
    setExpires(undefined);
  });
  const choices =
    card?.kind === "orders" ? card.orders : card && "choices" in card ? card.choices : undefined;
  function list() {
    lane.submit({ path: "chat", body: { requestId: client.id(), message: start } }, () => {
      setCard(undefined);
      setExpires(undefined);
    });
  }
  function pick(choiceId: string) {
    const found = choices?.find(
      (p) => p.trackChoiceId === choiceId || p.returnChoiceId === choiceId,
    );
    if (!card || !found) return;
    lane.submit(
      {
        path: "chat",
        until: deadline(card),
        body: { requestId: client.id(), threadId: card.threadId, version: card.version, choiceId },
        pick: {
          choiceId,
          ref: found.ref,
          operation: found.trackChoiceId === choiceId ? "tracking" : "eligibility",
        },
      },
      () => setCard(undefined),
    );
  }
  return { ...lane, list, pick, card, choices };
}
export type Draft = Extract<WishReply, { kind: "draft_wishlist" }>;
type Turn = { threadId: string; version: number };
export type WishProps = {
  client: Client;
  source: Reply;
  active: boolean;
  setActive: (v: boolean) => void;
};
export function useWish({ client, source, setActive }: WishProps) {
  const [turn, setTurn] = useState<Turn>();
  const [draft, setDraft] = useState<Draft>();
  const [message, setMessage] = useState("");
  const [info, tell] = useState("");
  const lane = useLane(
    client,
    (r) => {
      if (r.kind === "saved" || r.kind === "cancelled") {
        setDraft(undefined);
        setTurn(undefined);
        tell(
          r.kind === "saved"
            ? "Đã xác nhận lưu lúc " + time(r.confirmedAt) + "."
            : "Đã hủy yêu cầu lúc " + time(r.cancelledAt) + ".",
        );
        return;
      }
      setTurn({ threadId: r.threadId, version: r.version });
      if (r.kind === "draft_wishlist") setDraft(r);
      else if (r.kind === "decline") tell("Trợ lý không hỗ trợ thao tác này.");
      else if (r.kind === "clarify")
        tell(
          draft
            ? "Hãy dùng nút để xác nhận hoặc hủy. Bạn cũng có thể chọn sản phẩm khác."
            : "Hãy chọn sản phẩm muốn lưu.",
        );
    },
    (o) => {
      if (!o.retry || o.code === "SESSION_UNAVAILABLE") {
        setDraft(undefined);
        setTurn(undefined);
      }
    },
  );
  function expire() {
    setDraft(undefined);
    tell("Nháp đã hết hạn. Vui lòng chọn lại.");
  }
  useDeadline(deadline(draft), expire);
  function begin() {
    setActive(true);
    setMessage("");
    tell("");
  }
  function chat(text: string, { threadId, version }: Turn) {
    if (text.trim())
      lane.submit(
        {
          path: "wishlist/chat",
          until: deadline(source),
          body: { requestId: client.id(), threadId, version, message: text.trim() },
        },
        begin,
      );
  }
  function decide(path: "confirm" | "cancel") {
    if (!draft || Date.parse(draft.expiresAt) <= Date.now()) {
      expire();
      return;
    }
    lane.submit({ path, until: deadline(source), body: { draftId: draft.draftId } }, begin);
  }
  function back() {
    lane.reset();
    setActive(false);
    setTurn(undefined);
    setDraft(undefined);
    setMessage("");
    tell("");
  }
  return {
    ...lane,
    turn,
    draft,
    message,
    setMessage,
    notice: lane.error || info,
    decide,
    back,
    open: () => chat(openWish, source),
    send: () => turn && chat(message, turn),
  };
}
