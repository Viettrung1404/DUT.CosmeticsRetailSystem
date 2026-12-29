import { decode, validateInput, type Selection } from "./reader";
import type { ChatRequest } from "./contract";
import type { WishAction } from "./wishlist-contract";
export type Attempt = {
  path: "public/chat" | "chat" | WishAction;
  body: ChatRequest | { draftId: string };
  pick?: Selection;
  until?: number;
};
export type Post = (
  request: Attempt,
  signal: AbortSignal,
) => Promise<Pick<Response, "status" | "headers" | "json">>;
export const postBff: Post = ({ path, body }, signal) =>
  fetch("/api/agent/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    credentials: "same-origin",
    redirect: "error",
    cache: "no-store",
    signal,
  });
export type Outcome = {
  status: number;
  retry: boolean;
  code?: string;
  wait?: number;
  result?: ReturnType<typeof decode>;
};
function delay(header: string | null) {
  if (!header) return 0;
  if (/^\d{1,10}$/.test(header)) return Number(header) * 1000;
  const at = Date.parse(header);
  return Number.isFinite(at) && new Date(at).toUTCString() === header
    ? Math.max(0, at - Date.now())
    : 0;
}
export function channel(post: Post, valid: () => boolean) {
  let current: AbortController | undefined;
  function cancel(drain = false) {
    const prev = current;
    current = undefined;
    // Public reset discards the result but lets the bounded response finish.
    if (!drain) prev?.abort();
  }
  async function send(req: Attempt): Promise<Outcome | undefined> {
    if (current || !valid()) return;
    const controller = (current = new AbortController());
    const { signal } = controller;
    const live = () => current === controller && valid();
    const expired = () => req.until !== undefined && req.until <= Date.now();
    const timeout: Outcome = { status: 504, retry: true };
    async function exchange(): Promise<Outcome> {
      try {
        validateInput(req.path, req.body, req.pick);
      } catch {
        return { status: 400, retry: false };
      }
      for (let i = 0; ; i++) {
        if (!live() || expired()) return { status: 410, retry: false };
        const res = await post(req, signal);
        const { status } = res;
        // Finish reading a superseded public response within its original deadline.
        // Private data and all 401 bodies are discarded before parsing.
        if (signal.aborted || status === 401 || (!live() && req.path !== "public/chat"))
          return { status, retry: false };
        const data = await res.json().catch(() => null);
        if (!live() || signal.aborted || expired()) return { status: 410, retry: false };
        const wait = delay(res.headers.get("Retry-After"));
        if (status === 200 || status === 202) {
          const result = decode(req.path, req.body, status, data, req.pick);
          return { result, status, retry: status === 202, wait };
        }
        const code = typeof data?.code === "string" ? data.code : undefined;
        if (status === 428 && code === "SESSION_REQUIRED" && i === 0 && req.path === "public/chat")
          continue;
        return {
          status,
          code,
          wait,
          retry:
            status === 429 ||
            status === 502 ||
            status === 504 ||
            (status === 503 && code !== "AGENT_DISABLED"),
        };
      }
    }
    // Aborting fetch alone cannot settle a stalled body or an injected transport.
    const interrupted = new Promise<Outcome>((resolve) =>
      signal.addEventListener("abort", () => resolve(timeout), { once: true }),
    );
    const timer = setTimeout(() => controller.abort(), req.path === "public/chat" ? 18000 : 12000);
    try {
      const result = await Promise.race([exchange(), interrupted]);
      if (live()) return expired() ? { status: 410, retry: false } : result;
    } catch {
      if (live()) return expired() ? { status: 410, retry: false } : { status: 502, retry: true };
    } finally {
      clearTimeout(timer);
      if (current === controller) current = undefined;
    }
  }
  return { send, cancel, busy: () => !!current };
}
