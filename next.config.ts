import type { NextConfig } from "next";

/**
 * API_PROXY_TARGET (server-side, read at `next start`/`next dev`): when set, /api/* and
 * /health/* are forwarded to the backend so the browser talks to one origin and the
 * backend's CORS_ORIGINS needn't list this app (guide 6.13).
 */
const apiTarget = process.env.API_PROXY_TARGET?.replace(/\/$/, "");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: "standalone",
  poweredByHeader: false,
  async rewrites() {
    if (!apiTarget) return [];
    return [
      { source: "/api/:path*", destination: `${apiTarget}/api/:path*` },
      { source: "/health/:path*", destination: `${apiTarget}/health/:path*` },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
