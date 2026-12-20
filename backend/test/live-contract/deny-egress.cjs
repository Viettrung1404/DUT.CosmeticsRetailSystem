// Preload in the API process. Prisma's native engine uses the verified DB URL.
const { Socket } = require('node:net');
const { appendFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { output } = require('./environment.cjs');

Socket.prototype.connect = function denyExternalConnection() {
  appendFileSync(resolve(output, 'egress-denied.log'), 'Node outbound socket denied\n');
  throw new Error('Outbound sockets disabled in the contract API process');
};
