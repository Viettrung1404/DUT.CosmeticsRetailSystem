"use client";
import Link from "next/link";
import Image from "next/image";
import { Link2, Mail, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useQueryClient } from "@tanstack/react-query";
import { FormField } from "@/shared/ui/form-field";
import { authPost, authMessage } from "./client";
import { sessionChanged } from "./session-change";
import { useHydrated } from "@/shared/lib/use-hydrated";
import { safeReturnTo } from "@/shared/auth/contracts";
import { ApiError } from "@/shared/api/errors";
export function OAuthForm({
  code,
  returnTo,
  resumeCode = false,
  resumeLink = false,
}: {
  code: string | null;
  returnTo?: string;
  resumeCode?: boolean;
  resumeLink?: boolean;
}) {
  const hydrated = useHydrated();
  const [message, setMessage] = useState("");
  // A step hint only selects the field. The backend verifies the challenge, code and owner.
  const [sent, setSent] = useState(resumeCode);
  const [linkAfterEmail, setLinkAfterEmail] = useState(resumeLink);
  const [busy, setBusy] = useState(false);
  const { register, handleSubmit } = useForm<{ email: string; verificationToken: string }>();
  const query = useQueryClient();
  if (!code)
    return (
      <section className="auth-form" aria-busy={!hydrated}>
        <Image
          className="auth-emblem"
          src="/images/stitch/glowup-logo.webp"
          width={64}
          height={64}
          alt="GlowUp"
        />
        <span className="auth-state-icon">
          <ShieldCheck size={30} />
        </span>
        <p className="eyebrow">BẢO VỆ TÀI KHOẢN GLOWUP</p>
        <h1>Phiên xác thực đã hết hạn</h1>
        <p className="muted">Hãy bắt đầu lại từ trang đăng nhập trên cùng trình duyệt.</p>
        <Link className="button" href="/login">
          Về trang đăng nhập
        </Link>
      </section>
    );
  const linking = code === "ACCOUNT_LINK_REQUIRED" || linkAfterEmail;
  const continuation = sent
    ? linkAfterEmail
      ? "/oauth/continue?step=link"
      : "/oauth/continue?step=code"
    : "/oauth/continue";
  function showCodeField(show: boolean) {
    setSent(show);
    setMessage("");
    const url = new URL(window.location.href);
    if (show) url.searchParams.set("step", linkAfterEmail ? "link" : "code");
    else url.searchParams.delete("step");
    window.history.replaceState(null, "", url);
  }
  return (
    <section className="auth-form" aria-busy={!hydrated || busy}>
      <Image
        className="auth-emblem"
        src="/images/stitch/glowup-logo.webp"
        width={64}
        height={64}
        alt="GlowUp"
      />
      <p className="eyebrow">
        <ShieldCheck size={16} /> BẢO VỆ TÀI KHOẢN GLOWUP
      </p>
      <h1>{linking ? "Thêm một bước để liên kết tài khoản" : "Xác nhận email của bạn"}</h1>
      <p className="muted">Xác nhận thông tin kết nối để bảo vệ tài khoản của bạn.</p>
      <ol className="recovery-steps">
        <li aria-current={!sent ? "step" : undefined}>
          <Mail size={16} />
          1. Xác nhận email
        </li>
        <li aria-current={sent ? "step" : undefined}>
          <Link2 size={16} />
          2. Liên kết GlowUp
        </li>
      </ol>
      <p className="notice">
        {sent
          ? "Dán mã 64 ký tự từ email GlowUp. Mã chỉ có hiệu lực trong phiên này, tối đa 10 phút."
          : "Nhập email để nhận mã xác nhận. Mỗi phiên chỉ gửi một mã."}
      </p>
      {linking && (
        <p>
          Nếu chưa đăng nhập, hãy dùng mật khẩu của tài khoản GlowUp cần liên kết.{" "}
          <Link href={`/login?returnTo=${encodeURIComponent(continuation)}`}>
            Đăng nhập tài khoản →
          </Link>
        </p>
      )}
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
      <form
        method="post"
        onSubmit={(event) => {
          void handleSubmit(async (values) => {
            setBusy(true);
            setMessage("");
            try {
              if (!sent) {
                await authPost("oauth/email", { email: values.email });
                showCodeField(true);
                setMessage("Email xác nhận đã được gửi.");
              } else {
                const result = await authPost(linking ? "oauth/link" : "oauth/complete", {
                  verificationToken: values.verificationToken,
                });
                await sessionChanged(
                  query,
                  result.cart === "pending" ? "/account?cartMerge=pending" : safeReturnTo(returnTo),
                );
              }
            } catch (e) {
              if (!sent && e instanceof ApiError && e.code === "OAUTH_EMAIL_ALREADY_SENT") {
                showCodeField(true);
                setMessage("Vui lòng dùng mã đã gửi trong phiên này.");
              } else if (sent && e instanceof ApiError && e.code === "ACCOUNT_LINK_REQUIRED") {
                // The provider may omit email. Ownership can then be determined only after proof.
                setLinkAfterEmail(true);
                setMessage(
                  "Email này đã có tài khoản GlowUp. Đăng nhập bằng mật khẩu rồi nhập lại mã để liên kết.",
                );
              } else setMessage(authMessage(e));
            } finally {
              setBusy(false);
            }
          })(event);
        }}
      >
        {!sent ? (
          <FormField
            key="email"
            id="oauth-email"
            label="Email tài khoản"
            type="email"
            required
            autoComplete="email"
            {...register("email")}
          />
        ) : (
          <FormField
            key="code"
            id="oauth-proof"
            label="Mã xác nhận qua email"
            required
            minLength={64}
            maxLength={64}
            autoComplete="one-time-code"
            {...register("verificationToken")}
          />
        )}
        <button className="button full" disabled={!hydrated || busy}>
          {busy ? "Đang xử lý…" : sent ? "Xác nhận" : "Gửi email xác nhận"}
        </button>
      </form>
      <div className="auth-links">
        <button type="button" disabled={!hydrated || busy} onClick={() => showCodeField(!sent)}>
          {sent ? "Quay lại bước nhập email" : "Tôi đã có mã"}
        </button>
      </div>
    </section>
  );
}
