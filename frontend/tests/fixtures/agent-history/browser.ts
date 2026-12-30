import React, { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { useSession, useShopping, type Client } from "@/features/customer-agent/use-agent";
import type { Post } from "@/features/customer-agent/transport";
import { invalidateAgent } from "@/features/customer-agent/session";

declare global {
  interface Window {
    requests: Record<string, unknown>[];
  }
}
window.requests = [];
const post: Post = async ({ body }) => {
  window.requests.push(body);
  const input = body as { requestId: string; threadId?: string; version?: number };
  return new Response(
    JSON.stringify({
      kind: "navigation",
      action: "open_cart",
      text: "Bạn có thể mở giỏ hàng. Mình chưa thêm sản phẩm nào.",
      requestId: input.requestId,
      threadId: input.threadId ?? "thread-test",
      version: (input.version ?? 0) + 1,
      mode: "test",
      expiresAt: new Date(Date.now() + 900_000).toISOString(),
      choices: [],
    }),
  );
};
const useChat: (client: Client, persist: boolean) => ReturnType<typeof useShopping> = useShopping;
function Chat({ client }: { client: Client }) {
  const chat = useChat(client, true);
  return React.createElement(
    "div",
    null,
    React.createElement("pre", { "data-testid": "history" }, JSON.stringify(chat.history)),
    React.createElement("pre", { "data-testid": "error" }, chat.error),
    React.createElement(
      "button",
      { onClick: () => chat.send("Mở giỏ hàng"), disabled: chat.busy },
      "Send",
    ),
    React.createElement("button", { onClick: chat.reset }, "Reset"),
    React.createElement("button", { onClick: invalidateAgent }, "Invalidate"),
    React.createElement("a", { href: "/products/serum" }, "Product"),
  );
}
function Harness() {
  const { client, key } = useSession(post, () => crypto.randomUUID());
  return React.createElement(Chat, { key, client });
}
createRoot(document.getElementById("root")!).render(
  React.createElement(StrictMode, null, React.createElement(Harness)),
);
