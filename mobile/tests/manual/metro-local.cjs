// Preload only for the isolated Metro process. --localhost sets the advertised
// URL but does not guarantee the listening address of every dev server.
const server = require("node:net").Server.prototype;
const listen = server.listen;
server.listen = function (...args) {
  const first = args[0];
  if (typeof first === "object" && first?.port !== undefined) {
    args[0] = { ...first, host: "127.0.0.1" };
  } else if (typeof first === "number" || /^\d+$/.test(first)) {
    if (typeof args[1] === "string" || args[1] == null) args[1] = "127.0.0.1";
    else args.splice(1, 0, "127.0.0.1");
  }
  return listen.apply(this, args);
};
