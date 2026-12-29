// Rebind only the dynamic fields of the shared synthetic responses.
function reply(sample, body) {
  const data = { ...sample.data };
  if ("requestId" in body && "requestId" in data) {
    data.requestId = body.requestId;
    if ("version" in data) data.version = (body.version ?? 0) + 1;
  }
  if ("expiresAt" in data)
    data.expiresAt = new Date(Date.now() + 240000).toISOString();
  return data;
}
module.exports = { reply };
