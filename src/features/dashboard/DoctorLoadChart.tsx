"use client";

import { useTheme } from "@mui/material/styles";
import useMediaQuery from "@mui/material/useMediaQuery";
import { BarChart } from "@mui/x-charts/BarChart";
import { useReport } from "@/api/reports";
import { config } from "@/config";
import { ChartCard, HiddenTable } from "./ChartCard";

const intFmt = new Intl.NumberFormat(config.locale);

/** Today's appointments per doctor, stacked by outcome so far. */
export function DoctorLoadChart({ today }: { today: string }) {
  const theme = useTheme();
  const narrow = useMediaQuery(theme.breakpoints.down("sm"));
  const query = useReport("appointments", today, today, true);
  const rows = query.data?.rows ?? [];
  const p = theme.palette;

  const series = [
    { key: "completed", label: "Completed", color: p.primary.main },
    { key: "open", label: "Still open", color: p.info.main },
    { key: "no_show", label: "No-show", color: p.error.main },
    { key: "cancelled", label: "Cancelled", color: p.outline.main },
  ] as const;

  const dataset = rows.map((r) => ({
    doctor: r.doctor_name,
    completed: r.completed,
    open: r.open,
    no_show: r.no_show,
    cancelled: r.cancelled,
  }));
  const summary = `Appointments today by doctor: ${rows
    .map((r) => `${r.doctor_name} ${r.total} (${r.completed} completed, ${r.open} still open)`)
    .join("; ")}.`;

  return (
    <ChartCard
      title="Doctors today"
      subtitle="Each doctor's appointments, by outcome so far"
      query={query}
      isEmpty={rows.length === 0}
      emptyText="No doctor has appointments today."
      summary={summary}
      table={
        <HiddenTable
          caption="Appointments today by doctor"
          head={["Doctor", "Total", "Completed", "Still open", "No-show", "Cancelled"]}
          rows={rows.map((r) => [r.doctor_name, r.total, r.completed, r.open, r.no_show, r.cancelled])}
        />
      }
    >
      <BarChart
        dataset={dataset}
        layout="horizontal"
        height={Math.max(180, rows.length * 40 + 80)}
        margin={{ left: 0, right: 16, top: 8, bottom: 0 }}
        grid={{ vertical: true }}
        borderRadius={4}
        yAxis={[
          {
            scaleType: "band",
            dataKey: "doctor",
            width: narrow ? 104 : 148,
            categoryGapRatio: 0.35,
            disableLine: true,
            disableTicks: true,
            tickLabelStyle: { fontSize: 13 },
          },
        ]}
        xAxis={[{ tickMinStep: 1, disableLine: true, valueFormatter: (v: number) => intFmt.format(v), height: 28 }]}
        series={series.map((s) => ({
          dataKey: s.key,
          label: s.label,
          color: s.color,
          stack: "load",
          valueFormatter: (v: number | null) => intFmt.format(v ?? 0),
        }))}
        slotProps={{ legend: { position: { vertical: "top", horizontal: "start" } } }}
      />
    </ChartCard>
  );
}
