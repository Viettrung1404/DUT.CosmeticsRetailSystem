import type { NextConfig } from "next";

const config: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  devIndicators: process.env.SITE_URL === "http://127.0.0.1:3118" ? false : undefined,
  // Next dev logs the raw request URL before a route can reject a query string.
  logging: { incomingRequests: { ignore: [/^\/api\/agent\/chat(?:[/?]|$)/i] } },
  reactStrictMode: true,
  // ADR-002: opt in only once public cache/invalidation contracts exist.
  cacheComponents: false,
  images: { remotePatterns: [] },
};

export default config;
