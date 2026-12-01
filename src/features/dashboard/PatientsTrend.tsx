"use client";

import Box from "@mui/material/Box";
import { useTheme } from "@mui/material/styles";
import { BarChart } from "@mui/x-charts/BarChart";
import { useReport } from "@/api/reports";
import { config } from "@/config";
import { addDays, formatWeekdayDay } from "@/lib/time";
import { ChartCard, HiddenTable } from "./ChartCard";

const intFmt = new Intl.NumberFormat(config.locale);

/** Completed visits and new registrations per hospital day, the 7 days ending today. */
export function PatientsTrend({ today }: { today: string }) {
  const p = useTheme().palette;
  const from = addDays(today, -6);
  const query = useReport("patients", from, today, true);
  const report = query.data;
  const rows = report?.rows ?? [];
  const quiet = rows.every((r) => r.visits === 0 && r.registered === 0);
  const summary = `Last 7 days: ${rows
    .map((r) => `${formatWeekdayDay(r.day)} ${r.visits} visits, ${r.registered} new patients`)
    .join("; ")}.`;

  return (
    <ChartCard
      title="Patients, last 7 days"
      subtitle={
        report ? (
          <>
            <Box component="span" sx={{ fontWeight: 500, color: "text.primary", fontVariantNumeric: "tabular-nums" }}>
              {intFmt.format(report.totals.visits)}
            </Box>{" "}
            completed visits and{" "}
            <Box component="span" sx={{ fontWeight: 500, color: "text.primary", fontVariantNumeric: "tabular-nums" }}>
              {intFmt.format(report.totals.registered)}
            </Box>{" "}
            new patients since {formatWeekdayDay(from)}
          </>
        ) : (
          "Completed visits and new patients per day"
        )
      }
      query={query}
      isEmpty={quiet}
      emptyText="No visits or new patients in the last 7 days."
      summary={summary}
      table={
        <HiddenTable
          caption="Patients per day, last 7 days"
          head={["Day", "Completed visits", "Different patients seen", "New patients"]}
          rows={rows.map((r) => [formatWeekdayDay(r.day), r.visits, r.patients_seen, r.registered])}
        />
      }
    >
      <BarChart
        height={280}
        margin={{ left: 0, right: 16, top: 8, bottom: 0 }}
        grid={{ horizontal: true }}
        borderRadius={4}
        xAxis={[
          {
            scaleType: "band",
            data: rows.map((r) => r.day),
            valueFormatter: (d: string) => formatWeekdayDay(d),
            categoryGapRatio: 0.35,
            barGapRatio: 0.15,
            disableLine: true,
            disableTicks: true,
            height: 28,
          },
        ]}
        yAxis={[{ width: 40, tickMinStep: 1, disableLine: true, disableTicks: true, valueFormatter: (v: number) => intFmt.format(v) }]}
        series={[
          { label: "Completed visits", color: p.primary.main, data: rows.map((r) => r.visits), valueFormatter: (v) => intFmt.format(v ?? 0) },
          { label: "New patients", color: p.warning.main, data: rows.map((r) => r.registered), valueFormatter: (v) => intFmt.format(v ?? 0) },
        ]}
        slotProps={{ legend: { position: { vertical: "top", horizontal: "start" } } }}
      />
    </ChartCard>
  );
}
