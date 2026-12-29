async function main() {
  const http = await import("node:http");
  const { default: startNext } = await import("next");
  if (
    !process.send ||
    process.env.NODE_ENV !== "development" ||
    (process.env.AGENT_ORDER_LAB !== "1" &&
      process.env.AGENT_WISHLIST_LAB !== "1" &&
      process.env.WISH_WEB_DISABLED !== "1")
  )
    throw Error("isolated lab only");
  const app = startNext({ dev: true, webpack: true, hostname: "127.0.0.1", port: 3118 });
  await app.prepare();
  const handle = app.getRequestHandler();
  // Next records the original URL in dev traces before middleware runs.
  // This is the only host that enables private orders.
  const server = http.createServer((request, response) => {
    const raw = request.url ?? "";
    if (/^\/api\/agent\/(?:chat|wishlist\/chat|confirm|cancel)\/?\?/i.test(raw)) {
      response.writeHead(400, {
        "Cache-Control": "private, no-store",
        "Content-Type": "application/json",
        "Referrer-Policy": "no-referrer",
        Vary: "Cookie",
      });
      response.end(JSON.stringify({ code: "INVALID_INPUT" }));
      return;
    }
    return handle(request, response);
  });
  server.on("upgrade", app.getUpgradeHandler());
  process.once("disconnect", async () => {
    server.close();
    server.closeAllConnections();
    await app.close();
    process.exit();
  });
  server.listen(3118, "127.0.0.1", () => process.send({ ready: true }));
}
main().catch(() => process.exit(1));
