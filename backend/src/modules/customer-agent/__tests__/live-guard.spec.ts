import { createHmac } from "node:crypto";
import { ChatController } from "../chat.controller";

test("live controller requires server enablement, matching key and valid proof; ignores HTTP mode", async () => {
  const old = {
    NODE_ENV: process.env.NODE_ENV,
    AGENT_PUBLIC_ENABLED: process.env.AGENT_PUBLIC_ENABLED,
    AGENT_PUBLIC_KEY: process.env.AGENT_PUBLIC_KEY,
  };
  const key = "b".repeat(64),
    run = jest.fn(async () => ({ kind: "decline" }));
  const controller = new ChatController({ mode: "live", key, run });
  const res = { status: jest.fn() };
  const prefix = `public.agent.guest.${Date.now() + 30000}`;
  const token =
    prefix + "." + createHmac("sha256", key).update(prefix).digest("hex");
  try {
    process.env.NODE_ENV = "development";
    process.env.AGENT_PUBLIC_KEY = key;
    delete process.env.AGENT_PUBLIC_ENABLED;
    await expect(
      controller.chat({ requestId: "r", message: "hello" }, token, res as any),
    ).rejects.toMatchObject({ status: 503 });
    process.env.AGENT_PUBLIC_ENABLED = "1";
    process.env.AGENT_PUBLIC_KEY = "c".repeat(64);
    await expect(
      controller.chat({ requestId: "r", message: "hello" }, token, res as any),
    ).rejects.toMatchObject({ status: 503 });
    process.env.AGENT_PUBLIC_KEY = key;
    await expect(
      controller.chat(
        { requestId: "r", message: "hello" },
        "forged",
        res as any,
      ),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      controller.chat(
        { requestId: "r", message: "hello", mode: "live" },
        token,
        res as any,
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(run).not.toHaveBeenCalled();
    await controller.chat(
      { requestId: "r", message: "hello" },
      token,
      res as any,
    );
    expect(run).toHaveBeenCalledWith("guest", {
      requestId: "r",
      message: "hello",
    });
  } finally {
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
