"use client";

import Box from "@mui/material/Box";
import { useTheme } from "@mui/material/styles";
import { PieChart } from "@mui/x-charts/PieChart";
import type { AppointmentStatus, Dashboard } from "@/api/types";
import { config } from "@/config";
import { appointmentStatusLabel } from "@/lib/labels";
import { ChartCard, HiddenTable } from "./ChartCard";

const intFmt = new Intl.NumberFormat(config.locale);

export const STATUS_ORDER: AppointmentStatus[] = [
  "scheduled",
  "checked_in",
  "in_consultation",
  "completed",
  "no_show",
  "cancelled",
];

/** Status colours from DESIGN.md; the marker and cancelled use their darker inks so a slice shows on white. */
export function useStatusColors(): Record<AppointmentStatus, string> {
  const p = useTheme().palette;
  return {
    scheduled: p.info.main,
    checked_in: p.warning.main,
    in_consultation: p.marker.ink,
    completed: p.primary.main,
    no_show: p.error.main,
    cancelled: p.outline.main,
  };
}

const SIZE = 208;

export function AppointmentsDonut({ counts }: { counts: Dashboard["appointments_by_status"] }) {
  const colors = useStatusColors();
  const parts = STATUS_ORDER.map((s) => ({ status: s, count: counts[s] ?? 0 }));
  const total = parts.reduce((n, p) => n + p.count, 0);
  const share = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const summary = `${total} appointments today: ${parts.map((p) => `${appointmentStatusLabel[p.status]} ${p.count}`).join(", ")}.`;

  return (
    <ChartCard
      title="Today's appointments"
      subtitle="Everyone on today's list, by where they are now"
      isEmpty={total === 0}
      emptyText="No appointments for today yet."
      summary={summary}
      table={
        <HiddenTable
          caption="Today's appointments by status"
          head={["Status", "Appointments", "Share"]}
          rows={parts.map((p) => [appointmentStatusLabel[p.status], p.count, `${share(p.count)}%`])}
        />
      }
    >
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", columnGap: 4, rowGap: 2 }}>
        <Box sx={{ position: "relative", width: SIZE, height: SIZE, flexShrink: 0 }}>
          <PieChart
            width={SIZE}
            height={SIZE}
            margin={0}
            hideLegend
            series={[
              {
                data: parts
                  .filter((p) => p.count > 0)
                  .map((p) => ({ id: p.status, value: p.count, label: appointmentStatusLabel[p.status], color: colors[p.status] })),
                innerRadius: 68,
                outerRadius: 100,
                paddingAngle: 1.5,
                cornerRadius: 4,
                highlightScope: { fade: "global", highlight: "item" },
                valueFormatter: (v) => `${intFmt.format(v.value)} (${share(v.value)}%)`,
              },
            ]}
          />
          <Box
            aria-hidden
            sx={{ position: "absolute", inset: 0, display: "grid", placeContent: "center", textAlign: "center", pointerEvents: "none" }}
          >
            <Box sx={{ fontSize: "2rem", lineHeight: 1.1, fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>{intFmt.format(total)}</Box>
            <Box sx={{ typography: "body2", color: "text.secondary" }}>{total === 1 ? "appointment" : "appointments"}</Box>
          </Box>
        </Box>

        <Box component="ul" aria-hidden sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 1, minWidth: 200, flex: "1 1 200px", maxWidth: 320 }}>
          {parts.map((p) => (
            <Box
              component="li"
              key={p.status}
              sx={{ display: "flex", alignItems: "center", gap: 1.25, typography: "body2", color: p.count === 0 ? "text.muted" : "text.primary" }}
            >
              <Box sx={{ width: 12, height: 12, flexShrink: 0, borderRadius: "3px", bgcolor: colors[p.status], opacity: p.count === 0 ? 0.4 : 1 }} />
              <Box component="span" sx={{ flex: 1, color: p.count === 0 ? "text.muted" : "text.secondary" }}>
                {appointmentStatusLabel[p.status]}
              </Box>
              <Box component="span" sx={{ fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>
                {intFmt.format(p.count)}
              </Box>
              <Box component="span" sx={{ width: 40, textAlign: "right", color: "text.muted", fontVariantNumeric: "tabular-nums" }}>
                {share(p.count)}%
              </Box>
            </Box>
          ))}
        </Box>
      </Box>
    </ChartCard>
  );
}
