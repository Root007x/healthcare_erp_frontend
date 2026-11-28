import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Providers } from "@/components/Providers";
import { config } from "@/config";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: config.hospitalName, template: `%s | ${config.hospitalName}` },
  description: "Hospital operations: patients, appointments, clinical records, billing and pharmacy.",
  robots: { index: false, follow: false },
  icons: { icon: "/favicon.svg" },
};

export const viewport: Viewport = {
  themeColor: "#f3f5f2",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading the nonce opts every page into dynamic rendering, which the CSP needs.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" nonce={nonce}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
