import { NextResponse, type NextRequest } from "next/server";

/**
 * Per-request nonce Content Security Policy (guide 4.2: the refresh token lives in
 * JavaScript storage, so no script may run on this origin unless we put it there).
 */
function apiOrigin(): string {
  const base = process.env.NEXT_PUBLIC_API_BASE_URL ?? "";
  try {
    return base.startsWith("http") ? new URL(base).origin : "";
  } catch {
    return "";
  }
}

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV === "development";
  const connect = ["'self'", apiOrigin()].filter(Boolean).join(" ");

  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // MUI (Emotion, Popper, Tooltip) and the charts set inline style attributes, which nonces can't cover.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src ${connect}${isDev ? " ws: wss:" : ""}`,
    "worker-src 'self'",
    // Attachment previews (guide 3.2): a PDF fetched with the token, shown from a blob: URL.
    // The app builds such blobs only for PDF, JPEG and PNG (AttachmentPreview).
    "frame-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    isDev ? "" : "upgrade-insecure-requests",
  ]
    .filter(Boolean)
    .join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!api|health|_next/static|_next/image|favicon.svg|mockServiceWorker.js).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
