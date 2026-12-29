"use strict";
async function refreshDemoCredentials(read, principal, now = Date.now()) {
  const fresh = await read([
    "configure",
    "export-credentials",
    "--format",
    "process",
  ]);
  if (
    !["AccessKeyId", "SecretAccessKey", "SessionToken"].every(
      (k) => typeof fresh[k] === "string" && fresh[k],
    ) ||
    !(Date.parse(fresh.Expiration) > now + 120000)
  )
    throw Error("CREDENTIAL_REFRESH_FAILED");
  const subject = await read(["sts", "get-caller-identity"]);
  if (subject.Arn !== principal) throw Error("CREDENTIAL_PRINCIPAL_CHANGED");
  return fresh;
}
module.exports = { refreshDemoCredentials };
