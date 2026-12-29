"use strict";
// Call only for a known read operation, never for chat, model dispatch or writes.
async function retryReadonlyConnection(read) {
  try {
    return await read();
  } catch (error) {
    if (error?.code !== "P1001") throw error;
    return read();
  }
}
module.exports = { retryReadonlyConnection };
