import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { labKey } from "./server";
import { wishAnswer, wishChat, wishButton, openWish, type WishAction } from "./wishlist-contract";
import { getServerEnv } from "@/shared/config/env";
import { json, mutationBody } from "@/shared/auth/http";
import { authRuntime, sessionId } from "@/shared/auth/server";
import { bindOrderSession } from "@/shared/auth/store";
import { fetchWithTimeout } from "@/shared/api/transport";
import { readApiResponse } from "@/shared/api/response";
import { ApiError } from "@/shared/api/errors";

const codes: Record<number, string> = {
  400: "INVALID_INPUT",
  401: "SESSION_EXPIRED",
  403: "CUSTOMER_REQUIRED",
  404: "DRAFT_UNAVAILABLE",
  409: "TURN_CONFLICT",
  410: "DRAFT_EXPIRED",
  413: "BODY_TOO_LARGE",
  415: "JSON_REQUIRED",
  429: "RATE_LIMITED",
  502: "INVALID_RESPONSE",
  503: "SESSION_UNAVAILABLE",
  504: "REQUEST_TIMEOUT",
};
const disabled = () => json({ code: "AGENT_DISABLED" }, 503);
const invalid = () => json({ code: "INVALID_RESPONSE" }, 502);
export async function wishPost(request: Request, action: WishAction) {
  try {
    const key = labKey();
    if (!key || process.env.AGENT_WISHLIST_LAB !== "1") return disabled();
    const { SITE_URL, BACKEND_API_BASE_URL, BACKEND_TIMEOUT_MS } = getServerEnv();
    const url = new URL(request.url);
    if (
      request.headers.get("origin") !== SITE_URL ||
      (request.headers.get("host") ?? url.host) !== new URL(SITE_URL).host
    )
      return json({ code: "INVALID_ORIGIN" }, 403);
    const parsed = (action === "wishlist/chat" ? wishChat : wishButton).safeParse(
      await mutationBody(request),
    );
    if (!parsed.success || url.search || request.headers.has("idempotency-key"))
      return json({ code: "INVALID_INPUT" }, 400);
    const input = parsed.data;
    const id = await sessionId(),
      broker = authRuntime().broker,
      first = await broker.session(id);
    if (first.state !== "active") return json({ code: "SESSION_UNAVAILABLE" }, 503);
    const cookie = (await cookies()).get("glowup-agent-test")?.value ?? "";
    const sign = (s: string) => createHmac("sha256", key).update(s).digest("hex");
    const [guest, sig] = cookie.split(".");
    if (
      !sig ||
      !/^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(cookie) ||
      !timingSafeEqual(Buffer.from(sig), Buffer.from(sign("guest." + guest)))
    )
      return json({ code: "SESSION_EXPIRED" }, 401);
    if ("message" in input && input.message === openWish) await bindOrderSession(id, first, key);
    const expiry = String(Date.now() + 30000);
    const proof =
      guest +
      "." +
      expiry +
      "." +
      sign(JSON.stringify(["wish", guest, expiry, first.accessToken, action, input]));
    const result = await fetchWithTimeout(
      BACKEND_API_BASE_URL + "/agent/" + action,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Request-Id": crypto.randomUUID(),
          Authorization: "Bearer " + first.accessToken,
          "X-Wish-Proof": proof,
        },
        body: JSON.stringify(input),
      },
      BACKEND_TIMEOUT_MS,
    )
      .then(async (response) => ({
        status: response.status,
        data: (await readApiResponse(response, wishAnswer)).data,
      }))
      .catch((error: unknown) => ({ error }));
    const last = await broker.session(id);
    if (
      last.state !== "active" ||
      last.version !== first.version ||
      last.accessToken !== first.accessToken
    )
      return json({ code: "SESSION_EXPIRED" }, 401);
    if (labKey() !== key || process.env.AGENT_WISHLIST_LAB !== "1") return disabled();
    if ("error" in result) throw result.error;
    const { data, status } = result;
    if (status !== (data.kind === "processing" ? 202 : 200)) return invalid();
    if ("draftId" in input) {
      if (
        (data.kind !== "saved" && data.kind !== "cancelled") ||
        data.draftId !== input.draftId ||
        (action === "confirm") !== (data.kind === "saved")
      )
        return invalid();
    } else {
      if (!("requestId" in data) || data.requestId !== input.requestId) return invalid();
      if (
        data.kind !== "processing" &&
        (data.threadId !== input.threadId ||
          (input.message === openWish
            ? data.kind !== "ready"
            : data.kind === "ready" || data.version !== input.version + 1))
      )
        return invalid();
      if (
        data.kind === "draft_wishlist" &&
        (Date.parse(data.expiresAt) <= Date.now() ||
          Date.parse(data.expiresAt) > Date.now() + 300000)
      )
        return invalid();
    }
    return json(data, status);
  } catch (e) {
    if (!(e instanceof ApiError) || !codes[e.status])
      return json({ code: "SESSION_UNAVAILABLE" }, 503);
    const known =
      (e.status === 409 &&
        [
          "PRODUCT_CHANGED",
          "ALREADY_CONFIRMED",
          "CANCELLED",
          "SUPERSEDED",
          "REQUEST_CONFLICT",
          "KEY_CONFLICT",
        ].includes(e.code)) ||
      (e.status === 503 && e.code === "AGENT_DISABLED");
    return json({ code: known ? e.code : codes[e.status] }, e.status);
  }
}
