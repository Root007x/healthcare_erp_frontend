"use client";

import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import { config } from "@/config";
import { useMounted, useNow } from "@/lib/hooks";
import { hospitalClock, zoneShortName } from "@/lib/time";

/** The public pages' frame: brand and hospital time on top, the form in a card. */
export function AuthFrame({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <Box sx={{ display: "grid", minHeight: "100dvh", gridTemplateRows: "auto 1fr auto", px: { xs: 2, sm: 4 } }}>
      <Box component="header" sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", py: 2.5 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.25 }}>
          <Box component="svg" viewBox="0 0 32 32" aria-hidden sx={{ width: 28, height: 28 }}>
            <rect width="32" height="32" rx="8" fill="var(--mui-palette-primary-main)" />
            <path d="M13 7h6v6h6v6h-6v6h-6v-6H7v-6h6z" fill="var(--mui-palette-primary-contrastText)" />
          </Box>
          <Box component="span" sx={{ fontWeight: 500, color: "text.primary" }}>
            {config.hospitalName}
          </Box>
        </Box>
        <Clock />
      </Box>
      <Box component="main" sx={{ display: "flex", alignItems: "flex-start", justifyContent: "center", pt: "8vh" }}>
        {/* A card from sm up; on a phone the page itself is the surface. */}
        <Card
          sx={{
            width: "100%",
            maxWidth: 432,
            p: { xs: 0, sm: 4 },
            borderRadius: { xs: 0, sm: "28px" },
            border: { xs: 0, sm: 1 },
            borderColor: { sm: "divider" },
            bgcolor: { xs: "transparent", sm: "background.paper" },
          }}
        >
          <Box component="h1" sx={{ m: 0, typography: "h1" }}>
            {title}
          </Box>
          {intro && <Box sx={{ mt: 0.75, color: "text.secondary" }}>{intro}</Box>}
          <Box sx={{ mt: 3 }}>{children}</Box>
        </Card>
      </Box>
      <Box component="footer" sx={{ py: 2.5, typography: "caption", color: "text.muted" }}>
        For hospital staff. Every access to patient records is logged.
      </Box>
    </Box>
  );
}

function Clock() {
  const mounted = useMounted();
  const now = useNow(15_000);
  if (!mounted) return null;
  const { day, time } = hospitalClock(now);
  return (
    <Box component="p" sx={{ m: 0, textAlign: "right", typography: "body2", fontVariantNumeric: "tabular-nums", color: "text.secondary" }}>
      {day}, {time}{" "}
      <Box component="span" sx={{ color: "text.muted" }}>
        {zoneShortName()}
      </Box>
    </Box>
  );
}
