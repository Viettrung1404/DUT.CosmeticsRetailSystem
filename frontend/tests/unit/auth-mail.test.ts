import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/internal/auth-mail/route";

const smtp = vi.hoisted(() => ({ verify: vi.fn(), sendMail: vi.fn(), close: vi.fn() }));
vi.mock("nodemailer", () => ({ default: { createTransport: () => smtp } }));
const key = "a".repeat(64);
const token = "b".repeat(64);
const to = "test@example.test";
const user = "project@example.test";
const site = "https://shop.example.test";
const post = (body: object, auth = key) =>
  POST(
    new Request(site + "/api/internal/auth-mail", {
      method: "POST",
      headers: { authorization: "Bearer " + auth },
      body: JSON.stringify(body),
    }),
  );
beforeEach(() => {
  vi.stubEnv("AUTH_MAIL_RELAY_KEY", key);
  vi.stubEnv("AUTH_MAIL_USER", user);
  vi.stubEnv("AUTH_MAIL_PASS", "test");
  vi.stubEnv("SITE_URL", site);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
it("rejects invalid authentication, custom content and multiple addresses", async () => {
  expect((await post({ kind: "check" }, token)).status).toBe(401);
  for (const body of [
    { kind: "self-test", to },
    { kind: "verify", to, token, html: "extra" },
    { kind: "reset", to, token: "invalid" },
    { kind: "welcome", to: to + "," + user },
  ]) {
    expect((await post(body)).status).toBe(400);
  }
  expect(smtp.sendMail).not.toHaveBeenCalled();
  expect(smtp.verify).not.toHaveBeenCalled();
});
it("uses the real Next.js paths and sends the OAuth code as plain text", async () => {
  for (const kind of ["verify", "reset", "oauth"])
    expect((await post({ kind, to, token })).status).toBe(204);
  [site + "/verify-email?token=" + token, site + "/reset-password?token=" + token, token].forEach(
    (text, i) =>
      expect(smtp.sendMail).toHaveBeenNthCalledWith(
        i + 1,
        expect.objectContaining({ text: expect.stringContaining(text) }),
      ),
  );
});
it("verifies without sending and limits diagnostics to the configured mailbox", async () => {
  expect((await post({ kind: "check" })).status).toBe(204);
  expect(smtp.sendMail).not.toHaveBeenCalled();
  expect((await post({ kind: "self-test" })).status).toBe(204);
  expect(smtp.sendMail).toHaveBeenCalledWith(
    expect.objectContaining({
      to: expect.objectContaining({ address: user }),
      text: expect.not.stringContaining("https:"),
    }),
  );
});
it("hides SMTP errors from callers", async () => {
  smtp.sendMail.mockRejectedValueOnce(new Error("private"));
  const r = await post({ kind: "oauth", to, token });
  expect(r.status).toBe(503);
  expect(await r.text()).toBe("");
});
