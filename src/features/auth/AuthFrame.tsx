"use client";

import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import LockRounded from "@mui/icons-material/LockRounded";
import { config } from "@/config";
import { useMounted, useNow } from "@/lib/hooks";
import { hospitalClock, zoneShortName } from "@/lib/time";

const LOGGED_NOTE = "Every access to patient records is logged.";

/**
 * The public pages' frame. From md up: a teal branded panel beside the form; below md the
 * panel shrinks to a strip over the form. The form side keeps the page's one h1.
 */
export function AuthFrame({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <Box
      sx={{
        minHeight: "100dvh",
        display: "grid",
        gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "minmax(0, 45fr) minmax(0, 55fr)" },
        gridTemplateRows: { xs: "auto 1fr", md: "1fr" },
        bgcolor: "background.paper",
      }}
    >
      <BrandPanel />
      <Strip />

      <Box sx={{ display: "flex", flexDirection: "column", minWidth: 0, px: { xs: 2, sm: 4, md: 6 }, py: { xs: 4, md: 3 } }}>
        <Box sx={{ display: { xs: "none", md: "flex" }, justifyContent: "flex-end", color: "text.secondary" }}>
          <Clock />
        </Box>
        <Box
          component="main"
          sx={{ flex: 1, display: "flex", alignItems: { xs: "flex-start", md: "center" }, justifyContent: "center", py: { md: 4 } }}
        >
          <Box sx={{ width: "100%", maxWidth: 400 }}>
            <Box component="h1" sx={{ m: 0, typography: "h1" }}>
              {title}
            </Box>
            {intro && <Box sx={{ mt: 0.75, color: "text.secondary" }}>{intro}</Box>}
            <Box sx={{ mt: 3 }}>{children}</Box>
          </Box>
        </Box>
        <Box
          component="footer"
          sx={{ display: { xs: "flex", md: "none" }, alignItems: "center", gap: 0.75, pt: 4, typography: "caption", color: "text.muted" }}
        >
          <LockRounded sx={{ fontSize: 16 }} aria-hidden />
          {LOGGED_NOTE}
        </Box>
      </Box>
    </Box>
  );
}

/** The cross mark. `inverse` draws it light-on-teal for the panel. */
function Mark({ size, inverse }: { size: number; inverse?: boolean }) {
  return (
    <Box component="svg" viewBox="0 0 32 32" aria-hidden sx={{ width: size, height: size, flexShrink: 0 }}>
      <rect width="32" height="32" rx="8" fill={inverse ? "var(--mui-palette-primary-contrastText)" : "var(--mui-palette-primary-main)"} />
      <path
        d="M13 7h6v6h6v6h-6v6h-6v-6H7v-6h6z"
        fill={inverse ? "var(--mui-palette-primary-main)" : "var(--mui-palette-primary-contrastText)"}
      />
    </Box>
  );
}

function BrandPanel() {
  return (
    <Box
      component="aside"
      aria-label={config.hospitalName}
      sx={{
        display: { xs: "none", md: "flex" },
        position: "sticky",
        top: 0,
        height: "100dvh",
        overflow: "hidden",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: 4,
        p: { md: 5, lg: 7 },
        bgcolor: "primary.main",
        color: "primary.contrastText",
      }}
    >
      <Pattern />
      <Box sx={{ position: "relative", display: "flex", alignItems: "center", gap: 1.5 }}>
        <Mark size={48} inverse />
        <Box component="span" sx={{ fontSize: "1.125rem", fontWeight: 500, lineHeight: 1.3 }}>
          {config.hospitalName}
        </Box>
      </Box>

      <Box sx={{ position: "relative", maxWidth: 440 }}>
        <Box component="p" sx={{ m: 0, fontSize: { md: "2rem", lg: "2.5rem" }, lineHeight: 1.15, fontWeight: 500, letterSpacing: "-0.01em" }}>
          Staff workspace
        </Box>
        <Box component="p" sx={{ m: 0, mt: 1.5, fontSize: "1.0625rem", lineHeight: 1.55 }}>
          Appointments, records, pharmacy and billing in one place.
        </Box>
      </Box>

      <Box sx={{ position: "relative", display: "flex", alignItems: "center", gap: 1, typography: "body2" }}>
        <LockRounded sx={{ fontSize: 18 }} aria-hidden />
        {LOGGED_NOTE}
      </Box>
    </Box>
  );
}

/** Below md: the panel as a teal strip with the mark, the name and the clock. */
function Strip() {
  return (
    <Box
      component="header"
      sx={{
        display: { xs: "flex", md: "none" },
        alignItems: "center",
        justifyContent: "space-between",
        gap: 2,
        px: { xs: 2, sm: 4 },
        py: 1.5,
        bgcolor: "primary.main",
        color: "primary.contrastText",
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, minWidth: 0 }}>
        <Mark size={32} inverse />
        <Box component="span" sx={{ fontWeight: 500, overflowWrap: "anywhere" }}>
          {config.hospitalName}
        </Box>
      </Box>
      <Clock />
    </Box>
  );
}

/** Decorative: a pulse line across the panel and a scatter of small crosses. */
function Pattern() {
  const crosses = [
    [60, 70], [380, 40], [520, 150], [120, 260], [470, 330], [40, 520], [300, 600], [540, 560], [200, 760], [500, 820],
  ];
  return (
    <Box
      component="svg"
      aria-hidden
      focusable="false"
      viewBox="0 0 600 900"
      preserveAspectRatio="xMidYMid slice"
      sx={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
    >
      <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
        <path
          d="M0 690 H170 L190 660 L210 720 L232 600 L258 780 L280 690 H360 L376 670 L392 708 L406 690 H600"
          strokeWidth="3"
          opacity="0.18"
        />
        <g strokeWidth="2" opacity="0.12">
          {crosses.map(([x, y]) => (
            <path key={`${x}-${y}`} d={`M${x - 9} ${y} h18 M${x} ${y - 9} v18`} />
          ))}
        </g>
        <circle cx="560" cy="80" r="140" strokeWidth="2" opacity="0.08" />
        <circle cx="40" cy="860" r="180" strokeWidth="2" opacity="0.08" />
      </g>
    </Box>
  );
}

function Clock() {
  const mounted = useMounted();
  const now = useNow(15_000);
  if (!mounted) return null;
  const { day, time } = hospitalClock(now);
  return (
    <Box component="p" sx={{ m: 0, textAlign: "right", typography: "body2", fontVariantNumeric: "tabular-nums", color: "inherit", flexShrink: 0 }}>
      {day}, {time}{" "}
      <Box component="span" sx={{ opacity: 0.8 }}>
        {zoneShortName()}
      </Box>
    </Box>
  );
}
