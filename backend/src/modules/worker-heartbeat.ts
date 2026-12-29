import { Logger } from "@nestjs/common";

// Report the first successful poll after startup, then at most once an hour.
const last = new Map<string, number>();
export function workerHeartbeat(name: string) {
  if (process.env.MAINTENANCE_ENABLED !== "true") return;
  const now = Date.now();
  if (now - (last.get(name) ?? 0) < 3600000) return;
  last.set(name, now);
  Logger.log("maintenance " + name + " polled", "WorkerHeartbeat");
}
