import { requestSchema } from "@/features/customer-agent/contract";
import { orderAnswer } from "@/features/customer-agent/order-contract";
import { labKey } from "@/features/customer-agent/server";
import { getServerEnv } from "@/shared/config/env";
import { json, mutationBody } from "@/shared/auth/http";
import { authRuntime, sessionId } from "@/shared/auth/server";
import { bindOrderSession } from "@/shared/auth/store";
import { fetchWithTimeout } from "@/shared/api/transport";
import { readApiResponse } from "@/shared/api/response";
import { ApiError } from "@/shared/api/errors";

const errors: Record<number, string> = {
  400: "INVALID_INPUT",
  401: "SESSION_EXPIRED",
  403: "CUSTOMER_REQUIRED",
  404: "ORDER_UNAVAILABLE",
  409: "TURN_CONFLICT",
  413: "BODY_TOO_LARGE",
  415: "JSON_REQUIRED",
  429: "RATE_LIMITED",
  502: "INVALID_RESPONSE",
  503: "SESSION_UNAVAILABLE",
  504: "REQUEST_TIMEOUT",
};
export async function POST(request: Request) {
  try {
    const key = labKey();
    if (!key || process.env.AGENT_ORDER_LAB !== "1") return json({ code: "AGENT_DISABLED" }, 503);
    const { SITE_URL, BACKEND_API_BASE_URL, BACKEND_TIMEOUT_MS } = getServerEnv();
    const url = new URL(request.url);
    if (
      request.headers.get("origin") !== SITE_URL ||
      (request.headers.get("host") ?? url.host) !== new URL(SITE_URL).host
    )
      return json({ code: "INVALID_ORIGIN" }, 403);
    const parsed = requestSchema.safeParse(await mutationBody(request));
    if (!parsed.success || url.search) return json({ code: "INVALID_INPUT" }, 400);
    const input = parsed.data;
    const id = await sessionId(),
      broker = authRuntime().broker,
      first = await broker.session(id);
    if (first.state !== "active") return json({ code: "SESSION_UNAVAILABLE" }, 503);
    await bindOrderSession(id, first, key);
    // A late upstream error must not mask logout or a change of login.
    const result = await fetchWithTimeout(
      BACKEND_API_BASE_URL + "/agent/chat",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Request-Id": crypto.randomUUID(),
          Authorization: "Bearer " + first.accessToken,
        },
        body: JSON.stringify(input),
      },
      BACKEND_TIMEOUT_MS,
    )
      .then(async (response) => ({
        response,
        data: (await readApiResponse(response, orderAnswer)).data,
      }))
      .catch((error: unknown) => ({ error }));
    const last = await broker.session(id);
    if (
      last.state !== "active" ||
      last.version !== first.version ||
      last.accessToken !== first.accessToken
    )
      return json({ code: "SESSION_EXPIRED" }, 401);
    if (labKey() !== key || process.env.AGENT_ORDER_LAB !== "1")
      return json({ code: "AGENT_DISABLED" }, 503);
    if ("error" in result) throw result.error;
    const { response, data } = result;
    if (
      data.requestId !== input.requestId ||
      response.status !== (data.kind === "processing" ? 202 : 200)
    )
      return json({ code: "INVALID_RESPONSE" }, 502);
    if (
      data.kind !== "processing" &&
      ((input.threadId && input.threadId !== data.threadId) ||
        data.version !== (input.version ?? 0) + 1 ||
        Date.parse(data.expiresAt) <= Date.now() ||
        !!input.choiceId !==
          (["tracking", "eligibility"].includes(data.kind) ||
            (data.kind === "unverified" && data.operation !== "orders")))
    )
      return json({ code: "INVALID_RESPONSE" }, 502);
    return json(data, response.status);
  } catch (e) {
    if (!(e instanceof ApiError)) return json({ code: "SESSION_UNAVAILABLE" }, 503);
    const status = errors[e.status] ? e.status : 503;
    const code =
      (status === 503 && ["AGENT_DISABLED", "TURN_UNCERTAIN"].includes(e.code)) ||
      (status === 409 && e.code === "REQUEST_CONFLICT")
        ? e.code
        : errors[status];
    return json({ code }, status);
  }
}
