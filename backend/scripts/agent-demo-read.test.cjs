const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { retryReadonlyConnection } = require("./agent-demo-read.cjs");
test("one transient read connection failure is retried and returns source data", async () => {
  let calls = 0;
  const actual = { source: "synthetic CMS" };
  const r = await retryReadonlyConnection(async () => {
    if (++calls === 1) throw { code: "P1001" };
    return actual;
  });
  assert.equal(r, actual);
  assert.equal(calls, 2);
});
test("repeated connection error is propagated after exactly two reads", async () => {
  let calls = 0;
  await assert.rejects(() =>
    retryReadonlyConnection(async () => {
      calls++;
      throw { code: "P1001" };
    }),
  );
  assert.equal(calls, 2);
});
test("other errors are never retried or replaced with made up data", async () => {
  let calls = 0;
  await assert.rejects(() =>
    retryReadonlyConnection(async () => {
      calls++;
      throw Error("synthetic unavailable");
    }),
  );
  assert.equal(calls, 1);
});
