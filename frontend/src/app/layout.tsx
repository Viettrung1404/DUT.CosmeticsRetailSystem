import type { Metadata } from "next";
import { Be_Vietnam_Pro, Montserrat } from "next/font/google";
import { getServerEnv } from "@/shared/config/env";
import { PAGE_TITLE_TEMPLATE } from "@/shared/config/metadata";
import { Providers } from "./providers";
import { ChatWidget } from "@/features/customer-agent/chat-widget";
import { labKey, liveKey } from "@/features/customer-agent/server";
import "./globals.css";
import "@/features/catalog/content.css";
import "@/features/account/commerce.css";
import "@/features/checkout/payment.css";
import "leaflet/dist/leaflet.css";
import "@/features/checkout/checkout.css";

const bodyFont = Be_Vietnam_Pro({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-body",
  display: "swap",
});
const headingFont = Montserrat({
  subsets: ["latin", "vietnamese"],
  variable: "--font-montserrat",
  display: "swap",
});

export function generateMetadata(): Metadata {
  const index = getServerEnv().SEO_INDEXING_ENABLED === "true";
  return {
    metadataBase: new URL(getServerEnv().SITE_URL),
    referrer: "strict-origin-when-cross-origin",
    title: { default: "GlowUp", template: PAGE_TITLE_TEMPLATE },
    description: "GlowUp — Chăm sóc vẻ đẹp của bạn.",
    icons: {
      icon: { url: "/images/stitch/glowup-logo.webp", type: "image/webp", sizes: "160x160" },
    },
    robots: { index, follow: index },
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi" className={`${bodyFont.variable} ${headingFont.variable}`}>
      <body>
        <Providers>
          {children}
          {(liveKey() || labKey()) && <ChatWidget demo={!!labKey()} />}
        </Providers>
      </body>
    </html>
  );
}
