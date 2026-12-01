import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { AppRouterCacheProvider } from "@mui/material-nextjs/v16-appRouter";
import { Providers } from "@/components/Providers";
import { config } from "@/config";
import { tokens } from "@/theme/tokens";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: config.hospitalName, template: `%s | ${config.hospitalName}` },
  description: "Hospital operations: patients, appointments, clinical records, billing and pharmacy.",
  robots: { index: false, follow: false },
  icons: { icon: "/favicon.svg" },
};

export const viewport: Viewport = {
  themeColor: tokens.background,
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading the nonce opts every page into dynamic rendering, which the CSP needs.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" nonce={nonce}>
      {/* Extensions (ColorZilla, Grammarly…) add attributes to <body> before React loads;
          this ignores only <body>'s own attributes, not its children. */}
      <body suppressHydrationWarning>
        {/* MUI's styles carry the CSP nonce. */}
        <AppRouterCacheProvider options={{ nonce }}>
          <Providers>{children}</Providers>
        </AppRouterCacheProvider>
      </body>
    </html>
  );
}
