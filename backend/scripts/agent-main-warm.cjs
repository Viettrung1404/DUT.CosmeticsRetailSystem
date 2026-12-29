"use strict";
const { randomUUID } = require("node:crypto");
module.exports = async function warm(fetchLocal = fetch) {
  const origin = "http://localhost:3001";
  const home = await fetchLocal(origin + "/", {
    method: "GET",
    redirect: "error",
    signal: AbortSignal.timeout(60000),
  });
  if (!home.ok) throw Error("HOME_UNAVAILABLE");
  await home.arrayBuffer();
  // A new public guest receives a cookie at the BFF. Discard it without
  // resubmitting the message, so startup never invokes the model.
  const res = await fetchLocal(origin + "/api/agent/public/chat", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(60000),
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ requestId: randomUUID(), message: "Xin chào" }),
  });
  if (res.status !== 428 || (await res.json()).code !== "SESSION_REQUIRED")
    throw Error("CHAT_BOOTSTRAP");
};
