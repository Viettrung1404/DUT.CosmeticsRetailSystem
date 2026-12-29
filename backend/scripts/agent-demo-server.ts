import { lab } from "../test/agent-lab";
import { agentApp, seed } from "../test/agent-fixture";
import {
  bedrockTimeouts,
  type ModelPort,
} from "../src/modules/customer-agent/bedrock-transport";
import { randomUUID } from "node:crypto";

async function main() {
  if (
    !process.send ||
    !process.env.AGENT_TEST_KEY ||
    process.env.NODE_ENV !== "test"
  )
    throw Error("LAB_ONLY");
  const pending = new Map<
    string,
    { resolve: (v: any) => void; reject: () => void; timer: NodeJS.Timeout }
  >();
  const port: ModelPort = {
    compactQuotes: true,
    describeTools: true,
    timeouts: bedrockTimeouts,
    async send(scope, stage, body, allowed = async () => true) {
      if (
        !(await scope.current()) ||
        !(await allowed()) ||
        scope.enabled?.(stage) === false
      )
        throw Error("STALE");
      const id = randomUUID();
      const value = await new Promise<any>((resolve, reject) => {
        const timer = setTimeout(
          () => {
            pending.delete(id);
            reject(Error("BROKER_TIMEOUT"));
          },
          Math.max(1, scope.deadline - Date.now()),
        );
        pending.set(id, {
          resolve,
          reject: () => reject(Error("MODEL_UNAVAILABLE")),
          timer,
        });
        process.send?.({
          type: "model",
          id,
          stage,
          body,
          scope: { id: scope.id, guest: scope.guest, deadline: scope.deadline },
        });
      });
      if (
        !(await scope.current()) ||
        !(await allowed()) ||
        scope.enabled?.(stage) === false
      )
        throw Error("STALE");
      return value;
    },
  };
  process.on("message", (m: any) => {
    if (m.type !== "model-result") return;
    const entry = pending.get(m.id);
    if (entry) {
      clearTimeout(entry.timer);
      pending.delete(m.id);
      if (m.error) entry.reject();
      else entry.resolve(m.value);
    }
  });
  const env = await lab();
  const app = await agentApp(
    env,
    process.env.AGENT_TEST_KEY,
    false,
    undefined,
    process.env.AGENT_DEMO_LIVE === "1"
      ? () => ({
          port,
          explain: true,
          observeSearch: (trace) =>
            process.send?.({ type: "search-trace", trace }),
        })
      : undefined,
  );
  await seed(env.db);
  await app.cms.seed();
  const { retryReadonlyConnection } = require("./agent-demo-read.cjs");
  const content = app.cms.content;
  const faqs = content.faqs.bind(content);
  content.faqs = () => retryReadonlyConnection(faqs);
  await app.policy.retrieve("Chính sách đổi trả thế nào?");
  const keepAlive = setInterval(() => {
    void env.db.$queryRaw`SELECT 1`.catch(() => undefined);
  }, 30000);
  keepAlive.unref();
  await app.app.listen(3117, "127.0.0.1");
  process.send?.({ type: "ready", synthetic: true });
  process.once("disconnect", async () => {
    clearInterval(keepAlive);
    for (const e of pending.values()) {
      clearTimeout(e.timer);
      e.reject();
    }
    await app.app.close();
    await env.stop();
    process.exit();
  });
}
main().catch(() => {
  process.send?.({ type: "error", code: "LAB_START_FAILED" });
  process.exit(1);
});
