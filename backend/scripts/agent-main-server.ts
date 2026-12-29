import { bootstrap } from "../src/main";
import { liveSnapshot } from "./agent-main-snapshot";
import { writeFileSync, existsSync, unlinkSync } from "node:fs";
import { resolve } from "node:path";
async function main() {
  if (!process.send || process.env.AGENT_PUBLIC_ENABLED !== "1")
    throw Error("LAUNCHER_REQUIRED");
  const app = await bootstrap();
  async function snapshot() {
    writeFileSync(
      resolve(process.cwd(), "../.tmp/agent-main/source-snapshot.json"),
      JSON.stringify(await liveSnapshot(app), null, 2),
    );
  }
  await snapshot();
  // Operator-only file signal, no new HTTP endpoint and no model access.
  const marker = resolve(process.cwd(), "../.tmp/agent-main/snapshot-request");
  let reading = false;
  const observer = setInterval(async () => {
    if (reading || !existsSync(marker)) return;
    reading = true;
    unlinkSync(marker);
    try {
      await snapshot();
    } catch {
    } finally {
      reading = false;
    }
  }, 1000);
  observer.unref();
  process.send?.({ type: "ready" });
  let stopping = false;
  async function stop() {
    if (stopping) return;
    stopping = true;
    clearInterval(observer);
    await app.close();
    process.exit();
  }
  process.on("message", (m: any) => {
    if (m?.type === "stop") void stop();
  });
  process.once("disconnect", () => {
    void stop();
  });
}
main().catch(() => {
  process.send?.({ type: "error", code: "MAIN_START_FAILED" });
  process.exit(1);
});
