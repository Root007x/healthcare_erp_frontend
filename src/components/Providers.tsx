"use client";

import { useEffect, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import CssBaseline from "@mui/material/CssBaseline";
import { ThemeProvider } from "@mui/material/styles";
import { Toaster } from "sonner";
import { AuthProvider } from "@/auth/AuthProvider";
import { config } from "@/config";
import { makeQueryClient } from "@/lib/queryClient";
import { fontSans, theme } from "@/theme/theme";
import { tokens } from "@/theme/tokens";

/**
 * In mock mode the service worker must be running before the first request, so the
 * tree waits for it. In normal mode this renders immediately.
 */
function useMockWorker() {
  const [ready, setReady] = useState(!config.mockApi);
  useEffect(() => {
    if (!config.mockApi) return;
    let cancelled = false;
    void import("@/mocks/browser").then(({ startMockWorker }) =>
      startMockWorker().then(() => {
        if (!cancelled) setReady(true);
      }),
    );
    return () => {
      cancelled = true;
    };
  }, []);
  return ready;
}

const PHONE = "(max-width: 600px)"; // sonner's own mobile breakpoint
function usePhoneWidth() {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(PHONE);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(PHONE).matches,
    () => false,
  );
}

/**
 * Toasts sit where the next click rarely is. Actions here are right-aligned (row
 * actions, dialog footers, the sticky save bar), so on desktop and tablet toasts stack
 * bottom-left, lifted clear of a sticky bar. On a phone, where a dialog fills the width,
 * they go to the top, over the header rather than a dialog's buttons.
 */
function AppToaster() {
  const phone = usePhoneWidth();
  return (
    <Toaster
      position={phone ? "top-center" : "bottom-left"}
      offset={{ bottom: 88, left: 24 }}
      mobileOffset={{ top: 8, left: 8, right: 8 }}
      closeButton
      // The snackbar is dark in every theme: sonner's light one prints descriptions dark on it.
      theme="dark"
      // A Material snackbar: inverse surface, 4px corners, the theme's font.
      style={
        {
          "--normal-bg": tokens.inverseSurface,
          "--normal-text": tokens.inverseOnSurface,
          "--normal-border": tokens.inverseSurface,
          "--border-radius": "4px",
        } as CSSProperties
      }
      toastOptions={{
        duration: 5000,
        style: { fontFamily: fontSans, boxShadow: "0 3px 5px -1px rgb(0 0 0 / 0.2), 0 6px 10px 0 rgb(0 0 0 / 0.14)" },
      }}
    />
  );
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(makeQueryClient);
  const ready = useMockWorker();
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      {ready && (
        <QueryClientProvider client={client}>
          <AuthProvider>{children}</AuthProvider>
          <AppToaster />
        </QueryClientProvider>
      )}
    </ThemeProvider>
  );
}
