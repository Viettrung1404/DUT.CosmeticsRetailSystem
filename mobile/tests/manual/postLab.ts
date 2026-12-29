import type { Post } from "../../src/agent/transport";

// NativeAgentLab only. No broker cookies, device credentials or configurable URL.
const paths = ["public/chat", "chat", "wishlist/chat", "confirm", "cancel"];
export const postLab: Post = async ({ path, body }, signal) => {
  if (!__DEV__ || !paths.includes(path)) throw Error("Invalid lab request");
  return fetch("http://127.0.0.1:3118/api/agent/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    signal,
    body: JSON.stringify(body),
  });
};
