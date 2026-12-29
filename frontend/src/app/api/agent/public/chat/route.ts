import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { mutationBody, json } from "@/shared/auth/http";
import { cookieOptions } from "@/shared/auth/server";
import { fetchWithTimeout } from "@/shared/api/transport";
import { readApiResponse } from "@/shared/api/response";
import { ApiError } from "@/shared/api/errors";
import { getServerEnv } from "@/shared/config/env";
import { publicAgentKey, liveKey } from "@/features/customer-agent/server";
import { matchesTurn, requestSchema, responseSchema } from "@/features/customer-agent/contract";

const publicCodes = new Set([
  "INVALID_INPUT",
  "INVALID_ORIGIN",
  "JSON_REQUIRED",
  "BODY_TOO_LARGE",
  "AGENT_DISABLED",
  "INVALID_SESSION",
  "TURN_CONFLICT",
  "REQUEST_CONFLICT",
  "SESSION_UNAVAILABLE",
  "TURN_UNCERTAIN",
  "INVALID_RESPONSE",
  "REQUEST_TIMEOUT",
  "NETWORK_ERROR",
  "RATE_LIMITED",
]);

export async function POST(request: Request) {
  try {
    const key = publicAgentKey();
    if (!key) return json({ code: "AGENT_DISABLED" }, 503);
    const { SITE_URL, BACKEND_API_BASE_URL, BACKEND_TIMEOUT_MS } = getServerEnv();
    // Next can normalize the loopback URL to localhost while retaining the Host header.
    const host = request.headers.get("host") ?? new URL(request.url).host;
    if (host !== new URL(SITE_URL).host || request.headers.get("origin") !== SITE_URL)
      return json({ code: "INVALID_ORIGIN" }, 403);
    const input = requestSchema.safeParse(await mutationBody(request));
    if (!input.success) return json({ code: "INVALID_INPUT" }, 400);
    const jar = await cookies();
    const sign = (s: string) => createHmac("sha256", key).update(s).digest("hex");
    const cookie = liveKey() ? "glowup-agent-public" : "glowup-agent-test";
    const [id, signature] = jar.get(cookie)?.value.split(".") ?? [];
    if (
      !id ||
      !/^[a-f0-9]{64}$/.test(id) ||
      !signature ||
      !/^[a-f0-9]{64}$/.test(signature) ||
      !timingSafeEqual(Buffer.from(signature), Buffer.from(sign("guest." + id)))
    ) {
      const guest = randomBytes(32).toString("hex");
      jar.set(cookie, guest + "." + sign("guest." + guest), cookieOptions());
      return json({ code: "SESSION_REQUIRED" }, 428);
    }
    const proof = "public.agent." + id + "." + (Date.now() + 30000);
    // Keep the HTTP status, including pending replies. upstream() only returns data.
    const response = await fetchWithTimeout(
      BACKEND_API_BASE_URL + "/agent/public/chat",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Request-Id": crypto.randomUUID(),
          "X-Agent-Proof": proof + "." + sign(proof),
        },
        body: JSON.stringify(input.data),
      },
      BACKEND_TIMEOUT_MS,
    );
    const { data } = await readApiResponse(response, responseSchema);
    if (publicAgentKey() !== key) return json({ code: "AGENT_DISABLED" }, 503);
    if ("mode" in data && data.mode !== (liveKey() ? "live" : "test"))
      return json({ code: "INVALID_RESPONSE" }, 502);
    if (
      !matchesTurn(input.data, data) ||
      response.status !== (data.kind === "processing" ? 202 : 200)
    )
      return json({ code: "INVALID_RESPONSE" }, 502);
    return json(data, response.status);
  } catch (error) {
    if (!(error instanceof ApiError)) return json({ code: "SERVICE_UNAVAILABLE" }, 503);
    const reply = json(
      { code: publicCodes.has(error.code) ? error.code : "SERVICE_UNAVAILABLE" },
      error.status,
    );
    if (
      error.retryAfter &&
      (/^\d{1,10}$/.test(error.retryAfter) ||
        (Number.isFinite(Date.parse(error.retryAfter)) &&
          new Date(error.retryAfter).toUTCString() === error.retryAfter))
    )
      reply.headers.set("Retry-After", error.retryAfter);
    return reply;
  }
}
