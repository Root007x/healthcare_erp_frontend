import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: "standalone",
  poweredByHeader: false,
  experimental: {
    // src/proxy.ts forwards the API, and Next silently cuts off a body over this limit
    // (10 MB unless set). A patient's file may be 10 MB, plus the form around it.
    proxyClientMaxBodySize: "12mb",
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

export default function config(phase: string): NextConfig {
  // Same values as `bool` in src/config.ts.
  const mock = ["true", "1"].includes(process.env.NEXT_PUBLIC_MOCK_API ?? "");
  if (phase === PHASE_PRODUCTION_BUILD && mock && process.env.ALLOW_MOCK_BUILD !== "true") {
    throw new Error(
      "NEXT_PUBLIC_MOCK_API is on, so this build would show demo data and never reach the backend. " +
        "Set it to false (check .env.local too), or run `npm run build:mock` if you want a demo build.",
    );
  }
  return nextConfig;
}
