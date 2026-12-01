"use client";

import { useMemo } from "react";
import Box from "@mui/material/Box";
import { useTheme } from "@mui/material/styles";
import { LineChart } from "@mui/x-charts/LineChart";
import { useReport } from "@/api/reports";
import { config } from "@/config";
import { formatMoney, fromCents, toCents } from "@/lib/money";
import { addDays, formatWeekdayDay } from "@/lib/time";
import { ChartCard, HiddenTable } from "./ChartCard";

/** Money strings become numbers only to place points; every label is formatted from the string. */
const plot = (amount: string) => Number(fromCents(toCents(amount)));

/**
 * Short axis labels ("BDT 15K"). The code comes from the server: an unknown one makes Intl
 * throw, so fall back to plain compact numbers rather than take the page down.
 */
function compactMoney(currency: string): Intl.NumberFormat {
  try {
    return new Intl.NumberFormat(config.locale, { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 });
  } catch {
    return new Intl.NumberFormat(config.locale, { notation: "compact", maximumFractionDigits: 1 });
  }
}

/** Invoiced and collected per hospital day, the 7 days ending today. Needs reports:financial. */
export function RevenueTrend({ today }: { today: string }) {
  const p = useTheme().palette;
  const from = addDays(today, -6);
  const query = useReport("revenue", from, today, true);
  const report = query.data;
  const rows = report?.rows ?? [];
  const currency = report?.currency || config.currency;
  const money = (amount: string) => formatMoney(amount, currency);
  const compact = useMemo(() => compactMoney(currency), [currency]);

  const quiet = rows.every((r) => toCents(r.collected) === 0n && toCents(r.invoiced) === 0n);
  const summary = `Last 7 days: ${rows
    .map((r) => `${formatWeekdayDay(r.day)} invoiced ${money(r.invoiced)}, collected ${money(r.collected)}`)
    .join("; ")}.`;

  return (
    <ChartCard
      title="Revenue, last 7 days"
      subtitle={
        report ? (
          <>
            <Box component="span" sx={{ fontWeight: 500, color: "text.primary", fontVariantNumeric: "tabular-nums" }}>
              {money(report.totals.net_collected)}
            </Box>{" "}
            net collected since {formatWeekdayDay(from)}
          </>
        ) : (
          "Invoiced and collected per day"
        )
      }
      query={query}
      isEmpty={quiet}
      emptyText="No invoices or payments in the last 7 days."
      summary={summary}
      table={
        <HiddenTable
          caption="Revenue per day, last 7 days"
          head={["Day", "Invoiced", "Collected", "Refunded", "Net collected"]}
          rows={rows.map((r) => [formatWeekdayDay(r.day), money(r.invoiced), money(r.collected), money(r.refunded), money(r.net_collected)])}
        />
      }
    >
      <LineChart
        height={280}
        margin={{ left: 0, right: 32, top: 8, bottom: 0 }}
        grid={{ horizontal: true }}
        xAxis={[
          {
            scaleType: "point",
            data: rows.map((r) => r.day),
            valueFormatter: (d: string) => formatWeekdayDay(d),
            disableLine: true,
            disableTicks: true,
            height: 28,
          },
        ]}
        yAxis={[{ width: 64, disableLine: true, disableTicks: true, valueFormatter: (v: number) => compact.format(v) }]}
        series={[
          {
            id: "collected",
            label: "Collected",
            color: p.primary.main,
            data: rows.map((r) => plot(r.collected)),
            area: true,
            curve: "monotoneX",
            showMark: true,
            valueFormatter: (_v, { dataIndex }) => money(rows[dataIndex]?.collected ?? "0"),
          },
          {
            id: "invoiced",
            label: "Invoiced",
            color: p.info.main,
            data: rows.map((r) => plot(r.invoiced)),
            curve: "monotoneX",
            showMark: true,
            valueFormatter: (_v, { dataIndex }) => money(rows[dataIndex]?.invoiced ?? "0"),
          },
        ]}
        slotProps={{ legend: { position: { vertical: "top", horizontal: "start" } } }}
        sx={{
          '& .MuiLineChart-area[data-series="collected"]': { fillOpacity: 0.14, filter: "none" },
          "& .MuiLineChart-line": { strokeWidth: 2.5 },
          '& .MuiLineChart-line[data-series="invoiced"]': { strokeDasharray: "6 4" },
        }}
      />
    </ChartCard>
  );
}
