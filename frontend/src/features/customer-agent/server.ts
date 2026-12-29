import "server-only";
import { getServerEnv } from "@/shared/config/env";

export function labKey() {
  if (process.env.NODE_ENV === "production") return;
  const config = getServerEnv();
  const key = process.env.AGENT_TEST_KEY;
  if (
    config.SITE_URL === "http://127.0.0.1:3118" &&
    config.BACKEND_API_BASE_URL === "http://127.0.0.1:3117/api/v1" &&
    key &&
    /^[a-f0-9]{64}$/.test(key)
  )
    return key;
}

export function liveKey() {
  const config = getServerEnv();
  const key = process.env.AGENT_PUBLIC_KEY;
  if (process.env.AGENT_PUBLIC_ENABLED !== "1" || !key || !/^[a-f0-9]{64}$/.test(key)) return;
  const site = new URL(config.SITE_URL),
    backend = new URL(config.BACKEND_API_BASE_URL);
  if (
    site.origin !== process.env.AGENT_PUBLIC_ORIGIN ||
    backend.pathname !== "/api/v1" ||
    backend.username ||
    backend.password
  )
    return;
  if (
    process.env.NODE_ENV === "production" &&
    (site.protocol !== "https:" || backend.protocol !== "https:")
  ) return;
  return key;
}
export const publicAgentKey = () => liveKey() ?? labKey();
