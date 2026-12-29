import base from "../../vitest.config";

export default {
  ...base,
  test: { ...base.test, include: ["tests/manual/agent-loopback.test.ts"] },
};
