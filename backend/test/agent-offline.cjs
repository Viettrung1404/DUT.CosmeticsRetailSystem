// NODE_OPTIONS preload for the isolated agent test processes only.
const { Socket } = require('node:net');
const connect = Socket.prototype.connect;
Socket.prototype.connect = function (...args) {
  if (process.env.AGENT_DRY_RUN === '1') throw Error('No sockets in dry-run');
  const [options, second] = Array.isArray(args[0]) ? args[0] : args;
  const host = typeof options === 'object' ? options.host :
    typeof second === 'string' ? second : undefined;
  if (host && !['127.0.0.1', '::1', 'localhost'].includes(host)) {
    throw new Error('Only loopback connections are allowed in the agent test lab');
  }
  return connect.apply(this, args);
};
