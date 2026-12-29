import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { OAuthForm } from "@/features/authentication/oauth-form";
import { safeReturnTo } from "@/shared/auth/contracts";

function render(code: string | null, resumeCode: boolean, resumeLink = false) {
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(OAuthForm, { code, resumeCode, resumeLink }),
    ),
  );
}

it("returns to the code field after signing into the existing account", () => {
  const html = render("ACCOUNT_LINK_REQUIRED", true);
  expect(html).toContain('id="oauth-proof"');
  expect(html).not.toContain('id="oauth-email"');
  const login = new URL(
    html.match(/href="(\/login\?returnTo=[^"]+)"/)?.[1] || "/",
    "https://shop.test",
  );
  expect(safeReturnTo(login.searchParams.get("returnTo"))).toBe("/oauth/continue?step=code");
});

it("allows a user who already has a code to resume without another email", () => {
  const html = render("EMAIL_VERIFICATION_REQUIRED", false);
  expect(html).toContain('id="oauth-email"');
  expect(html).toContain("Tôi đã có mã");
});

it("never restores a missing or expired challenge from the step hint", () => {
  const html = render(null, true, true);
  expect(html).toContain("Phiên xác thực đã hết hạn");
  expect(html).not.toContain('id="oauth-proof"');
});

it("offers authenticated linking when the provider did not supply the account email", () => {
  const html = render("EMAIL_VERIFICATION_REQUIRED", true, true);
  expect(html).toContain("Đăng nhập tài khoản");
  expect(html).toContain('id="oauth-proof"');
  expect(html).toContain(encodeURIComponent("/oauth/continue?step=link"));
});
