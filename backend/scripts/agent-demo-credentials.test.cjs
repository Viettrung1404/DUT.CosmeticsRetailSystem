const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { refreshDemoCredentials } = require("./agent-demo-credentials.cjs");
const now = Date.parse("2026-12-28T11:00:00Z");
const synthetic = {
  AccessKeyId: "synthetic-access",
  SecretAccessKey: "synthetic-secret",
  SessionToken: "synthetic-token",
  Expiration: "2026-12-28T12:00:00Z",
};
test("refresh accepts temporary credentials only for the verified principal", async () => {
  const calls = [];
  const fresh = await refreshDemoCredentials(
    async (args) => {
      calls.push(args);
      return args[0] === "sts" ? { Arn: "synthetic-principal" } : synthetic;
    },
    "synthetic-principal",
    now,
  );
  assert.equal(fresh, synthetic);
  assert.equal(calls.length, 2);
});
test("changed principal locks refresh", async () => {
  await assert.rejects(() =>
    refreshDemoCredentials(
      async (args) => (args[0] === "sts" ? { Arn: "foreign" } : synthetic),
      "synthetic-principal",
      now,
    ),
  );
});
test("expired credential never reaches the identity check", async () => {
  let calls = 0;
  await assert.rejects(() =>
    refreshDemoCredentials(
      async () => {
        calls++;
        return { ...synthetic, Expiration: "2026-12-28T11:01:00Z" };
      },
      "synthetic-principal",
      now,
    ),
  );
  assert.equal(calls, 1);
});
test("missing session token cannot become a long term credential fallback", async () => {
  await assert.rejects(() =>
    refreshDemoCredentials(
      async () => ({ ...synthetic, SessionToken: "" }),
      "synthetic-principal",
      now,
    ),
  );
});
