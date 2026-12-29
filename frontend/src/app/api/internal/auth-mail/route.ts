import { timingSafeEqual } from "node:crypto";
import nodemailer from "nodemailer";
import { z } from "zod";

export const runtime = "nodejs";

// No caller-supplied subject, sender, link or HTML. The backend only selects a template.
const recipient = z.email().max(254);
const command = z.union([
  z.object({ kind: z.enum(["check", "self-test"]) }).strict(),
  z.object({ kind: z.enum(["welcome", "changed"]), to: recipient }).strict(),
  z
    .object({
      kind: z.enum(["oauth", "verify", "reset"]),
      to: recipient,
      token: z.string().regex(/^[0-9a-f]{64}$/),
    })
    .strict(),
]);

function message(data: Extract<z.infer<typeof command>, { to: string }>, site: string) {
  switch (data.kind) {
    case "oauth":
      return {
        subject: "Mã xác minh đăng nhập GlowUp",
        text: `Chỉ nhập mã này trên GlowUp để xác nhận đăng nhập hoặc liên kết tài khoản. Mã có hiệu lực tối đa 10 phút. Không chia sẻ mã với người khác.\n\n${data.token}`,
      };
    case "verify":
      return {
        subject: "Xác thực tài khoản GlowUp của bạn",
        text: `Mở liên kết dưới đây để xác thực địa chỉ email của bạn trên GlowUp.\n\n${site}/verify-email?token=${data.token}`,
      };
    case "reset":
      return {
        subject: "Đặt lại mật khẩu GlowUp",
        text: `Bạn có thể đặt lại mật khẩu trong 30 phút bằng liên kết sau.\n\n${site}/reset-password?token=${data.token}`,
      };
    case "welcome":
      return {
        subject: "Chào mừng bạn đến với GlowUp",
        text: `Tài khoản của bạn đã được xác minh. Truy cập GlowUp tại ${site}.`,
      };
    case "changed":
      return {
        subject: "Mật khẩu GlowUp đã thay đổi",
        text: "Nếu bạn không thực hiện thay đổi này, hãy liên hệ bộ phận hỗ trợ GlowUp ngay.",
      };
  }
}

export async function POST(request: Request) {
  const key = process.env.AUTH_MAIL_RELAY_KEY;
  const credential = request.headers.get("authorization") ?? "";
  if (
    !key ||
    !/^[a-f0-9]{64}$/.test(key) ||
    !/^Bearer [a-f0-9]{64}$/.test(credential) ||
    !timingSafeEqual(Buffer.from(credential), Buffer.from(`Bearer ${key}`))
  ) {
    return new Response(null, { status: 401 });
  }
  const result = command.safeParse(await request.json().catch(() => null));
  if (!result.success) return new Response(null, { status: 400 });
  const site = process.env.SITE_URL;
  const user = process.env.AUTH_MAIL_USER;
  const pass = process.env.AUTH_MAIL_PASS;
  if (!site || !/^https:\/\/[a-z0-9.-]+$/.test(site) || !user || !pass) {
    return new Response(null, { status: 503 });
  }
  const smtp = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 587,
    secure: false,
    requireTLS: true,
    auth: { user, pass },
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 8000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  try {
    const data = result.data;
    if ("to" in data) {
      const { subject, text } = message(data, site);
      await smtp.sendMail({
        from: { name: "GlowUp", address: user },
        to: { name: "", address: data.to },
        subject,
        text:
          "token" in data
            ? text + "\n\nNếu bạn không yêu cầu mã hoặc liên kết, vui lòng bỏ qua thư này."
            : text,
      });
    } else if (data.kind === "self-test") {
      await smtp.sendMail({
        from: { name: "GlowUp", address: user },
        to: { name: "", address: user },
        subject: "GlowUp · Kiểm tra đường gửi email xác thực",
        text: "Đây là thư tự kiểm tra kết nối giữa GlowUp và hộp thư của dự án. Không cần thực hiện thao tác nào.",
      });
    } else {
      await smtp.verify();
    }
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 503 });
  } finally {
    smtp.close();
  }
}
