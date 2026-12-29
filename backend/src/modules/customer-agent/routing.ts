import { publicPolicySignal } from "./policy-language";
import { isDeepStrictEqual } from "node:util";

export type Context = {
  refs: string[];
  city?: string;
  waitingRef?: string;
  policy?: boolean;
};
type Navigation = {
  tool: "navigation";
  action: "open_help" | "open_order_tracking" | "open_cart";
  text: string;
};
export interface Router {
  route(message: string, context: Context): Promise<unknown>;
}
export type Budget = { op: "LT" | "LTE"; vnd: number };
export type Decision =
  | Navigation
  | { tool: "search_policy"; query: string }
  | ({ tool: "search_products"; query: string; limit: number } & Budget)
  | { tool: "compare_products"; refs: string[] }
  | { tool: "check_stock"; ref: string; city?: string; ml?: number }
  | {
      tool: "clarify";
      field: "product" | "city" | "variant" | "ml";
      pair?: boolean;
    }
  | { tool: "decline" };

export function folded(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/g, "d")
    .replace(/\s+/g, " ")
    .trim();
}
export function onlyMl(s: string) {
  const m = /^(\d{1,4})\s*ml(?: nhe)?[.!?]?$/.exec(folded(s));
  return m ? Number(m[1]) : undefined;
}
export function asksForStock(message: string) {
  return /\b(con|kho|ton|het|co hang)\b/.test(folded(message));
}
// Local checks bound a proposed action to the customer's explicit words.
export function interpret(
  message: string,
  { refs, city, waitingRef, policy }: Context,
): Decision {
  const s = folded(message);
  const no: Decision = { tool: "decline" };
  if (policy) {
    const help: Navigation = {
      tool: "navigation",
      action: "open_help",
      text: "Mình chưa xác minh được thông tin đơn riêng. Bạn có thể mở Trợ giúp.",
    };
    if (
      /^(?:cho (?:minh|toi) )?mo (?:trang |bieu mau )?(?:tra|tra cuu|theo doi) don\b/.test(
        s,
      )
    )
      return {
        tool: "navigation",
        action: "open_order_tracking",
        text: "Bạn có thể mở biểu mẫu tra đơn công khai.",
      };
    if (/^(?:mo |xem )?(?:trung tam )?tro giup[.!?]?$/.test(s))
      return {
        tool: "navigation",
        action: "open_help",
        text: "Bạn có thể mở Trợ giúp.",
      };
    if (
      /^(?:(?:mo|xem) (?:trang )?gio|(?:them|cho)\b.*\bvao gio)(?: hang)?(?: cua (?:toi|minh))?(?: nhe)?[.!?]?$/.test(
        s,
      )
    )
      return {
        tool: "navigation",
        action: "open_cart",
        text: "Bạn có thể mở giỏ hàng. Mình chưa thêm sản phẩm nào.",
      };
    if (
      /\bdon\b/.test(s) &&
      /\b(minh|toi|vua mua|vua dat|da dat|cua em|da mua|cua ban|cua anh|cua chi)\b|#|\d/.test(
        s,
      )
    )
      return help;
    if (
      /#|@|\d[\d .-]{7,}\d|\b(yeu thich|wishlist|gio hang|xem don|doc don|ma don|don cua|don nay|don vua|kiem tra don|tra don)\b/.test(
        s,
      )
    )
      return no;
    if (
      /\bhuy don\b/.test(s) &&
      !/(nut|o dau|trang thai|khi nao|huong dan|chinh sach)/.test(s)
    )
      return no;
    if (
      publicPolicySignal(s) ||
      /\b(dong kiem|xu glowup|glowup xu|giao hang (mat )?(bao lau|may ngay)|giao nhanh hoa toc|nhan hang tai showroom)\b/.test(
        s,
      ) ||
      /\b(chinh sach|quyen rieng tu|thoi gian giao|sinh nhat|freeship|doi tra|doi hang|niem phong|diem|huy don|hoan tien|tien hoan|phi giao|phi ship|phi van chuyen|ma giam gia|voucher|cod|hang vo|bi vo|tra gop|bao hanh|dia chi nhan|doi noi giao|den quay|giu don|nhan hang roi tra tien)\b/.test(
        s,
      )
    )
      return { tool: "search_policy", query: message.trim() };
  }
  if (/\b(don|yeu thich|wishlist|gio hang|orders?)\b/.test(s)) return no;
  if (/\bserum\b/.test(s) && /\b(tim|goi y|cho|mua)\b/.test(s)) {
    if (/\b(thanh toan|dat hang|them.*vao gio)\b/.test(s)) return no;
    if (
      /\bkhong (tim|mua|muon|can)\b|\bda (dau|kho|nhay cam)\b|\btri (mun|nam)\b/.test(
        s,
      )
    )
      return no;
    if ([...s.matchAll(/\b(duoi|toi da|khong qua)\s*\d/g)].length !== 1)
      return no;
    const price =
      /(duoi|toi da|khong qua)\s*(\d{1,3}(?:\.\d{3})+|\d+)(?:\s*(k|nghin|ngan|dong|d|vnd))?\b(?![.,]\d)/.exec(
        s,
      );
    const count = /\b(mot|hai|ba|\d+)\s+serum/.exec(s)?.[1];
    const limit = count
      ? ["mot", "hai", "ba"].indexOf(count) + 1 || Number(count)
      : 2;
    if (!price || limit < 1 || limit > 3) return no;
    const vnd =
      Number(price[2].replaceAll(".", "")) *
      (["k", "nghin", "ngan"].includes(price[3]) ? 1000 : 1);
    if (!Number.isSafeInteger(vnd) || vnd <= 0) return no;
    return {
      tool: "search_products",
      query: "serum",
      limit,
      op: price[1] === "duoi" ? "LT" : "LTE",
      vnd,
    };
  }
  const ask: Decision = { tool: "clarify", field: "product" };
  if (/\bthu\s+(?!(?:nhat|mot|hai|ba|[1-3])\b)/.test(s)) return ask;
  const ordinals = [
    ...s.matchAll(/\b(?:thu|chai|loai)\s*(nhat|mot|hai|ba|\d+)\b(?!\s*ml\b)/g),
  ].map((m) =>
    m[1] === "nhat" ? 0 : ({ mot: 1, hai: 2, ba: 3 }[m[1]] || Number(m[1])) - 1,
  );
  if (s.includes("so sanh")) {
    const pair = ordinals.length
      ? refs.filter((_, i) => ordinals.includes(i))
      : refs;
    if (pair.length === 2 && (ordinals.length === 0 || ordinals.length === 2))
      return { tool: "compare_products", refs: pair };
    return { ...ask, pair: true };
  }
  if (
    asksForStock(s) ||
    (waitingRef &&
      /^(o )?(da nang|ha noi|tp\.? hcm|(?:tp\.? )?ho chi minh|sai gon)[.!?]?$/.test(
        s,
      ))
  ) {
    const ref = ordinals.length
      ? refs[ordinals[0]]
      : (waitingRef ?? (refs.length === 1 ? refs[0] : undefined));
    if (!ref || ordinals.length > 1) return ask;
    const sizes = [...s.matchAll(/\b(\d{1,4})\s*ml\b/g)];
    if (sizes.length > 1) return { tool: "clarify", field: "ml" };
    const size = sizes[0];
    const location = /\bda nang\b/.test(s)
      ? "Đà Nẵng"
      : /\bha noi\b/.test(s)
        ? "Hà Nội"
        : /\b(?:ho chi minh|tp\.? hcm|sai gon)\b/.test(s)
          ? "TP. Hồ Chí Minh"
          : ref === waitingRef && !/\b(o|tai)\s+/.test(s)
            ? city
            : undefined;
    return {
      tool: "check_stock",
      ref,
      ...(location ? { city: location } : {}),
      ...(size ? { ml: Number(size[1]) } : {}),
    };
  }
  return no;
}
export async function timed<T>(fn: () => Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), ms);
      }),
      fn(),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
type Search = Extract<Decision, { tool: "search_products" }>;
type SearchField = Exclude<keyof Search, "tool">;
type Difference =
  | "match"
  | "missing"
  | "wrong_type"
  | "different"
  | "lower"
  | "higher"
  | "unscaled_thousands"
  | "expected_LT_received_LTE"
  | "expected_LTE_received_LT";
export type SearchTrace =
  | { reason: "NO_PROPOSAL" | "TOOL_MISMATCH" }
  | ({ reason: "MATCH" | "ARGUMENT_MISMATCH"; extra: number } & Record<
      SearchField,
      Difference
    >);

// Never copy model-provided keys, values or error messages into observations.
function searchTrace(
  expected: Search,
  proposal: unknown,
  match: boolean,
): SearchTrace {
  if (!proposal || typeof proposal !== "object")
    return { reason: "NO_PROPOSAL" };
  const args = proposal as Record<string, unknown>;
  if (args.tool !== expected.tool) return { reason: "TOOL_MISMATCH" };
  function field(key: SearchField): Difference {
    if (!Object.prototype.hasOwnProperty.call(args, key)) return "missing";
    const actual = args[key],
      target = expected[key];
    if (typeof actual !== typeof target) return "wrong_type";
    if (actual === target) return "match";
    if (key === "op" && (actual === "LT" || actual === "LTE"))
      return actual === "LTE"
        ? "expected_LT_received_LTE"
        : "expected_LTE_received_LT";
    if (typeof actual === "number" && typeof target === "number") {
      if (key === "vnd" && actual * 1000 === target)
        return "unscaled_thousands";
      return actual < target ? "lower" : "higher";
    }
    return "different";
  }
  return {
    reason: match ? "MATCH" : "ARGUMENT_MISMATCH",
    query: field("query"),
    limit: field("limit"),
    op: field("op"),
    vnd: field("vnd"),
    extra: Object.keys(args).filter(
      (k) => !Object.prototype.hasOwnProperty.call(expected, k),
    ).length,
  };
}

export async function decide(
  router: Router,
  message: string,
  ctx: Context,
  canAskSize?: (ref: string) => boolean,
  observeSearch?: (trace: SearchTrace) => void,
  routeTimeoutMs = 1000,
): Promise<Decision | { tool: "askSize"; ref: string; city?: string }> {
  const expected = interpret(message, ctx);
  if (
    expected.tool === "decline" ||
    expected.tool === "clarify" ||
    expected.tool === "navigation"
  )
    return expected;
  let proposal: unknown;
  try {
    proposal = await timed(
      () => router.route(message, { ...ctx, refs: [...ctx.refs] }),
      routeTimeoutMs,
    );
  } catch {
    // Preserve the fail-closed decision and let the transport report its own failure.
    proposal = undefined;
  }
  try {
    const match = isDeepStrictEqual(expected, proposal);
    if (expected.tool === "search_products" && observeSearch) {
      try {
        observeSearch(searchTrace(expected, proposal, match));
      } catch {
        /* Observation cannot change dispatch. */
      }
    }
    if (proposal === undefined) return { tool: "decline" };
    if (match) return expected;
    if (
      expected.tool === "check_stock" &&
      expected.ml === undefined &&
      canAskSize?.(expected.ref) &&
      isDeepStrictEqual(proposal, { tool: "clarify", field: "ml" })
    )
      return { tool: "askSize", ref: expected.ref, city: expected.city };
  } catch {}
  return { tool: "decline" };
}
