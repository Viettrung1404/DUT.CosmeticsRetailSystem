import { ConfigService } from "@nestjs/config";
import { NodemailerEmailService } from "../nodemailer-email.service";

describe("Auth mail over HTTPS", () => {
  const site = "https://shop.example.test";
  const email = "qa@example.test";
  const token = "a".repeat(64);
  const key = "b".repeat(64);
  const service = (origin = site) =>
    new NodemailerEmailService(
      new ConfigService({
        AUTH_MAIL_RELAY_KEY: key,
        FRONTEND_URL: origin,
        PUBLIC_WEB_URL: site,
      }),
    );
  afterEach(() => {
    jest.restoreAllMocks();
  });
  it("sends fixed commands to the storefront, never forwards profile data", async () => {
    const request = jest
      .spyOn(global, "fetch")
      .mockResolvedValue(new Response(null, { status: 204 }));
    const sender = service();
    await sender.sendOAuthVerificationEmail(email, token);
    await sender.sendPasswordResetEmail(email, "<name>", token);
    await sender.sendVerificationEmail(email, "<name>", token);
    await sender.sendWelcomeEmail(email, "<name>");
    await sender.sendPasswordChangedEmail(email, "<name>");
    expect(
      request.mock.calls.map(([url, options]) => {
        expect(url).toBe(site + "/api/internal/auth-mail");
        expect(options?.redirect).toBe("error");
        expect(options?.headers).toMatchObject({
          authorization: "Bearer " + key,
        });
        return JSON.parse(String(options?.body));
      }),
    ).toEqual(
      ["oauth", "reset", "verify", "welcome", "changed"].map((kind, i) => ({
        kind,
        to: email,
        ...(i < 3 ? { token } : {}),
      })),
    );
  });
  it("rejects a different origin and propagates delivery failure to OAuth", async () => {
    const request = jest
      .spyOn(global, "fetch")
      .mockResolvedValue(new Response(null, { status: 503 }));
    await expect(
      service("https://other.test").sendOAuthVerificationEmail(email, token),
    ).rejects.toThrow("OAUTH_EMAIL_DELIVERY_FAILED");
    expect(request).not.toHaveBeenCalled();
    await expect(
      service().sendOAuthVerificationEmail(email, token),
    ).rejects.toThrow("OAUTH_EMAIL_DELIVERY_FAILED");
    expect(request).toHaveBeenCalledTimes(1);
  });
});
