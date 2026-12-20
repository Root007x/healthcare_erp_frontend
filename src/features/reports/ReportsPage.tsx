"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import type { UseQueryResult } from "@tanstack/react-query";
import { downloadFile } from "@/api/client";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  DateInput,
  DayText,
  EmptyState,
  ErrorNotice,
  Field,
  LoadingBlock,
  MoneyText,
  PageHeader,
  Section,
  Tab,
  Table,
  TabList,
  TabPanel,
  Tabs,
  TBody,
  TD,
  TH,
  THead,
  TR,
  fieldAria,
} from "@/components/ui";
import { config } from "@/config";
import { useHospitalToday, useSearchParamState } from "@/lib/hooks";
import { humanize, paymentMethodLabel, serviceCategoryLabel, sexLabel } from "@/lib/labels";
import { medicineLabel } from "@/lib/medicine";
import { formatMoney, toCents } from "@/lib/money";
import { daysBetween, firstOfMonth, formatDay, isValidDay, setHospitalZone } from "@/lib/time";
import type {
  AppointmentsReport,
  Money,
  PatientsReport,
  PaymentMethod,
  PharmacyReport,
  RevenueReport,
  ServiceCategory,
  Sex,
} from "@/api/types";
import { useReport, type ReportMap, type ReportName } from "@/api/reports";
import { BarListChart, ColumnChart, type ChartDatum } from "./charts";
import Box from "@mui/material/Box";
import DownloadRounded from "@mui/icons-material/DownloadRounded";
import RefreshRounded from "@mui/icons-material/RefreshRounded";

const REPORTS: { key: ReportName; label: string; perms: string[] }[] = [
  { key: "revenue", label: "Revenue", perms: ["reports:financial"] },
  { key: "appointments", label: "Appointments", perms: ["reports:operational"] },
  { key: "patients", label: "Patients", perms: ["reports:operational"] },
  { key: "pharmacy", label: "Pharmacy", perms: ["reports:operational", "pharmacy:manage"] },
];

export function ReportsPage() {
  return (
    <Guard any={["reports:financial", "reports:operational", "pharmacy:manage"]}>
      <Reports />
    </Guard>
  );
}

/* ------------------------------------------------------------- the period */

interface PeriodErrors {
  from?: string;
  to?: string;
}

/** Guide 3.11: both days included, from not after to, at most 366 days. */
function checkPeriod(from: string, to: string): PeriodErrors {
  const e: PeriodErrors = {};
  if (!isValidDay(from)) e.from = "Enter a valid day.";
  if (!isValidDay(to)) e.to = "Enter a valid day.";
  if (e.from || e.to) return e;
  if (from > to) e.from = "The first day can't be after the last day.";
  else if (daysBetween(from, to) + 1 > 366) e.to = "Choose a period of at most 366 days.";
  return e;
}

const intFmt = new Intl.NumberFormat(config.locale);
const fmtInt = (n: number | null | undefined) => (n === null || n === undefined ? "–" : intFmt.format(n));
const dayMonthFmt = new Intl.DateTimeFormat(config.locale, { day: "numeric", month: "short", timeZone: "UTC" });
const dayMonth = (day: string) => (day ? dayMonthFmt.format(new Date(day + "T00:00:00Z")) : "");
/** Chart geometry only; displayed amounts stay strings. */
const toNumber = (amount: string | null | undefined) => Number(toCents(amount)) / 100;

/* ------------------------------------------------------------------ page */

function Reports() {
  const { canAny } = useAuth();
  const today = useHospitalToday();
  const reports = REPORTS.filter((r) => canAny(...r.perms));

  const [reportParam, setReport] = useSearchParamState("report");
  const [fromParam, setFrom] = useSearchParamState("from");
  const [toParam] = useSearchParamState("to");

  const current = reports.find((r) => r.key === reportParam)?.key ?? reports[0]?.key;
  const to = toParam || today;
  const from = fromParam || firstOfMonth(isValidDay(to) ? to : today);
  const errors = checkPeriod(from, to);
  const valid = !errors.from && !errors.to;

  const [draftFrom, setDraftFrom] = useState(from);
  const [draftTo, setDraftTo] = useState(to);
  const [draftErrors, setDraftErrors] = useState<PeriodErrors>({});
  // When the applied period changes (link, back button, reset), the form follows it.
  const periodKey = `${from}|${to}`;
  const [syncedKey, setSyncedKey] = useState(periodKey);
  if (syncedKey !== periodKey) {
    setSyncedKey(periodKey);
    setDraftFrom(from);
    setDraftTo(to);
  }

  const apply = (e: FormEvent) => {
    e.preventDefault();
    const errs = checkPeriod(draftFrom, draftTo);
    setDraftErrors(errs);
    if (errs.from || errs.to) return;
    setFrom(draftFrom, { to: draftTo });
  };

  const thisMonth = () => {
    setDraftErrors({});
    setFrom(null, { to: null });
  };

  if (!current) return null;

  return (
    <>
      <PageHeader
        title="Reports"
        description="Figures for a period of hospital days, both ends included. The tables are the full record; the CSV holds the same rows."
      />

      <Box
        component="form"
        onSubmit={apply}
        sx={{ mb: 2.5, display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: 1.5 }}
        noValidate
        aria-label="Report period"
      >
        <Field label="From" htmlFor="period-from" error={draftErrors.from}>
          <DateInput
            {...fieldAria("period-from", draftErrors.from)}
            value={draftFrom}
            min="1900-01-01"
            max="2999-12-31"
            onChange={(e) => setDraftFrom(e.target.value)}
            sx={{ width: "176px" }}
          />
        </Field>
        <Field label="To" htmlFor="period-to" error={draftErrors.to}>
          <DateInput
            {...fieldAria("period-to", draftErrors.to)}
            value={draftTo}
            min="1900-01-01"
            max="2999-12-31"
            onChange={(e) => setDraftTo(e.target.value)}
            sx={{ width: "176px" }}
          />
        </Field>
        {/* mb-5: level with the date boxes, above their day-in-words line. */}
        <Button type="submit" variant="primary" sx={{ mb: 2.5 }}>
          Show period
        </Button>
        {(fromParam || toParam) && (
          <Button variant="ghost" onClick={thisMonth} sx={{ mb: 2.5 }}>
            This month so far
          </Button>
        )}
      </Box>

      {!valid && (
        <ErrorNotice sx={{ mb: 2.5 }} error={new Error(errors.from ?? errors.to ?? "Choose a valid period.")} />
      )}

      <Tabs value={current} onValueChange={(v) => setReport(v)}>
        <TabList label="Reports">
          {reports.map((r) => (
            <Tab key={r.key} value={r.key}>
              {r.label}
            </Tab>
          ))}
        </TabList>
        {reports.map((r) => (
          <TabPanel key={r.key} value={r.key}>
            {current === r.key && <ReportView name={r.key} from={from} to={to} enabled={valid} />}
          </TabPanel>
        ))}
      </Tabs>
    </>
  );
}

function ReportView({ name, from, to, enabled }: { name: ReportName; from: string; to: string; enabled: boolean }) {
  const query = useReport(name, from, to, enabled);
  switch (name) {
    case "revenue":
      return (
        <Shell name={name} from={from} to={to} enabled={enabled} query={query}>
          {(d) => <Revenue data={d as RevenueReport} />}
        </Shell>
      );
    case "appointments":
      return (
        <Shell name={name} from={from} to={to} enabled={enabled} query={query}>
          {(d) => <Appointments data={d as AppointmentsReport} />}
        </Shell>
      );
    case "patients":
      return (
        <Shell name={name} from={from} to={to} enabled={enabled} query={query}>
          {(d) => <Patients data={d as PatientsReport} />}
        </Shell>
      );
    case "pharmacy":
      return (
        <Shell name={name} from={from} to={to} enabled={enabled} query={query}>
          {(d) => <Pharmacy data={d as PharmacyReport} />}
        </Shell>
      );
  }
}

/* ------------------------------------------------------- shared report frame */

function Shell({
  name,
  from,
  to,
  enabled,
  query,
  children,
}: {
  name: ReportName;
  from: string;
  to: string;
  enabled: boolean;
  query: UseQueryResult<ReportMap[ReportName]>;
  children: (data: ReportMap[ReportName]) => ReactNode;
}) {
  const { data, error, isPending, isFetching, refetch } = query;
  const zone = data?.period.timezone;
  useEffect(() => {
    setHospitalZone(zone);
  }, [zone]);

  if (!enabled) return null;

  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 1.5 }}>
        <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
          {data ? (
            <>
              <DayText day={data.period.date_from} long /> to <DayText day={data.period.date_to} long />
              <Box component="span" sx={{ color: "text.muted" }}>
                {" "}
                · hospital days in {data.period.timezone}
              </Box>
            </>
          ) : (
            <>
              <DayText day={from} long /> to <DayText day={to} long />
            </>
          )}
        </Box>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
          <Button
            variant="ghost"
            size="sm"
            icon={<RefreshRounded sx={{ fontSize: 14 }} aria-hidden />}
            onClick={() => refetch()}
            loading={isFetching && !isPending}
          >
            Refresh
          </Button>
          <DownloadCsv name={name} from={from} to={to} />
        </Box>
      </Box>

      {error && !data ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending || !data ? (
        <LoadingBlock label="Preparing the report" />
      ) : (
        <Box sx={{ "& > :not(:last-child)": { mb: 3 }, opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          {error && <ErrorNotice error={error} onRetry={() => refetch()} compact />}
          {children(data)}
        </Box>
      )}
    </Box>
  );
}

function DownloadCsv({ name, from, to }: { name: ReportName; from: string; to: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      await downloadFile(
        `/reports/${name}`,
        { date_from: from, date_to: to, format: "csv" },
        `${name}_${from}_${to}.csv`,
      );
      toast("CSV downloaded");
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 1 }}>
      <Button size="sm" icon={<DownloadRounded sx={{ fontSize: 14 }} aria-hidden />} loading={busy} onClick={download}>
        Download CSV
      </Button>
      {error ? <ErrorNotice error={error} compact sx={{ maxWidth: "448px" }} /> : null}
    </Box>
  );
}

/* ------------------------------------------------------------ table parts */

function Foot({ children }: { children: ReactNode }) {
  return (
    <Box component="tfoot" sx={{ borderTop: 1, borderColor: "outline.strong", fontWeight: 500 }}>
      {children}
    </Box>
  );
}

function Breakdown({
  title,
  rows,
  head,
}: {
  title: string;
  /** The label column's heading, then one per value column. */
  head: [string, ...string[]];
  rows: { key: string; label: string; values: ReactNode[] }[];
}) {
  return (
    <Section title={title} sx={{ minWidth: "0px" }}>
      {rows.length === 0 ? (
        <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
          Nothing in this period.
        </Box>
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>{head[0]}</TH>
              {head.slice(1).map((h) => (
                <TH key={h} align="right">
                  {h}
                </TH>
              ))}
            </tr>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.key}>
                <TD>{r.label}</TD>
                {r.values.map((v, i) => (
                  <TD key={i} align="right">
                    {v}
                  </TD>
                ))}
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Section>
  );
}

/** Largest amount first. */
const byAmountDesc = (a: Money, b: Money) => {
  const d = toCents(b) - toCents(a);
  return d > 0n ? 1 : d < 0n ? -1 : 0;
};

/** A category of the revenue report: a service category, or "medicines". */
const categoryLabel = (c: string) =>
  c === "medicines" ? "Medicines" : (serviceCategoryLabel[c as ServiceCategory] ?? humanize(c));

/* ----------------------------------------------------------------- revenue */

function Revenue({ data }: { data: RevenueReport }) {
  const currency = data.currency || config.currency;
  const t = data.totals;
  const chart: ChartDatum[] = data.rows.map((r) => ({
    key: r.day,
    label: formatDay(r.day),
    axisLabel: dayMonth(r.day),
    value: toNumber(r.net_collected),
    display: formatMoney(r.net_collected, currency),
  }));
  const methods = [...data.by_method].sort((a, b) => byAmountDesc(a.net_collected, b.net_collected));
  const categories = [...data.by_category].sort((a, b) => byAmountDesc(a.billed, b.billed));

  return (
    <>
      {chart.length > 1 && (
        <ColumnChart
          title="Net collected per day"
          summary={`Collected minus refunded, in ${currency}. A day of refunds can go below zero.`}
          data={chart}
          seriesName="Net collected"
          negativeAlert
        />
      )}
      {data.rows.length === 0 ? (
        <EmptyState title="No days in this period" />
      ) : (
        <Table>
          <Box
            component="caption"
            sx={{
              position: "absolute",
              width: "1px",
              height: "1px",
              p: 0,
              m: "-1px",
              overflow: "hidden",
              clip: "rect(0, 0, 0, 0)",
              whiteSpace: "nowrap",
              border: 0,
            }}
          >
            Revenue per day, with totals
          </Box>
          <THead>
            <tr>
              <TH>Day</TH>
              <TH align="right">Invoices</TH>
              <TH align="right">Invoiced</TH>
              <TH align="right">Discounts</TH>
              <TH align="right">Returned</TH>
              <TH align="right">Credited</TH>
              <TH align="right">Payments</TH>
              <TH align="right">Collected</TH>
              <TH align="right">Refunds</TH>
              <TH align="right">Refunded</TH>
              <TH align="right">Net collected</TH>
            </tr>
          </THead>
          <TBody>
            {data.rows.map((r) => (
              <TR key={r.day}>
                <TD>
                  <DayText day={r.day} />
                </TD>
                <TD align="right">{fmtInt(r.invoices)}</TD>
                <TD align="right">
                  <MoneyText amount={r.invoiced} currency={currency} />
                </TD>
                <TD align="right">
                  <MoneyText amount={r.discounts} currency={currency} />
                </TD>
                <TD align="right">
                  <MoneyText amount={r.returned} currency={currency} />
                </TD>
                <TD align="right">
                  <MoneyText amount={r.credited} currency={currency} />
                </TD>
                <TD align="right">{fmtInt(r.payments)}</TD>
                <TD align="right">
                  <MoneyText amount={r.collected} currency={currency} />
                </TD>
                <TD align="right">{fmtInt(r.refunds)}</TD>
                <TD align="right">
                  <MoneyText amount={r.refunded} currency={currency} />
                </TD>
                <TD align="right">
                  <MoneyText amount={r.net_collected} currency={currency} strong />
                </TD>
              </TR>
            ))}
          </TBody>
          <Foot>
            <tr>
              <TD>Totals</TD>
              <TD align="right">{fmtInt(t.invoices)}</TD>
              <TD align="right">
                <MoneyText amount={t.invoiced} currency={currency} />
              </TD>
              <TD align="right">
                <MoneyText amount={t.discounts} currency={currency} />
              </TD>
              <TD align="right">
                <MoneyText amount={t.returned} currency={currency} />
              </TD>
              <TD align="right">
                <MoneyText amount={t.credited} currency={currency} />
              </TD>
              <TD align="right">{fmtInt(t.payments)}</TD>
              <TD align="right">
                <MoneyText amount={t.collected} currency={currency} />
              </TD>
              <TD align="right">{fmtInt(t.refunds)}</TD>
              <TD align="right">
                <MoneyText amount={t.refunded} currency={currency} />
              </TD>
              <TD align="right">
                <MoneyText amount={t.net_collected} currency={currency} strong />
              </TD>
            </tr>
          </Foot>
        </Table>
      )}
      <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: { lg: "repeat(2, minmax(0, 1fr))" } }}>
        <Breakdown
          title="By payment method"
          head={["Method", "Collected", "Refunded", "Net collected"]}
          rows={methods.map((m) => ({
            key: m.method,
            label: paymentMethodLabel[m.method as PaymentMethod] ?? humanize(m.method),
            values: [
              <MoneyText key="c" amount={m.collected} currency={currency} />,
              <MoneyText key="r" amount={m.refunded} currency={currency} />,
              <MoneyText key="n" amount={m.net_collected} currency={currency} strong />,
            ],
          }))}
        />
        <Breakdown
          title="Insurers and companies"
          head={["Kind", "Count", "Amount"]}
          rows={[
            { key: "in", label: "Received from payers", n: t.payer_payments, amount: t.from_payers },
            { key: "out", label: "Refunded to payers", n: t.payer_refunds, amount: t.refunded_to_payers },
            { key: "off", label: "Written off", n: t.write_offs, amount: t.written_off },
          ].map((r) => ({
            key: r.key,
            label: r.label,
            values: [fmtInt(r.n), <MoneyText key="a" amount={r.amount} currency={currency} />],
          }))}
        />
        <Breakdown
          title="Billed by category"
          head={["Category", "Before discounts"]}
          rows={categories.map((c) => ({
            key: c.category,
            label: categoryLabel(c.category),
            values: [<MoneyText key="b" amount={c.billed} currency={currency} />],
          }))}
        />
      </Box>
    </>
  );
}

/* ------------------------------------------------------------ appointments */

function Appointments({ data }: { data: AppointmentsReport }) {
  const t = data.totals;
  const chart: ChartDatum[] = [...data.rows]
    .sort((a, b) => b.total - a.total)
    .slice(0, 15)
    .map((r) => ({ key: r.doctor_id, label: r.doctor_name, value: r.total, display: fmtInt(r.total) }));

  if (data.rows.length === 0) {
    return (
      <EmptyState title="No appointments in this period">Choose a longer period or another range of days.</EmptyState>
    );
  }

  return (
    <>
      {chart.length > 1 && (
        <BarListChart
          title="Appointments per doctor"
          summary={
            data.rows.length > chart.length
              ? `The ${chart.length} busiest of ${data.rows.length} doctors; the table lists everyone.`
              : "All appointments in the period, walk-ins included."
          }
          data={chart}
          seriesName="Appointments"
        />
      )}
      <Table>
        <Box
          component="caption"
          sx={{
            position: "absolute",
            width: "1px",
            height: "1px",
            p: 0,
            m: "-1px",
            overflow: "hidden",
            clip: "rect(0, 0, 0, 0)",
            whiteSpace: "nowrap",
            border: 0,
          }}
        >
          Appointments per doctor, with totals
        </Box>
        <THead>
          <tr>
            <TH>Doctor</TH>
            <TH align="right">Total</TH>
            <TH align="right">Walk-ins</TH>
            <TH align="right">Completed</TH>
            <TH align="right">Cancelled</TH>
            <TH align="right">No-show</TH>
            <TH align="right">Still open</TH>
          </tr>
        </THead>
        <TBody>
          {data.rows.map((r) => (
            <TR key={r.doctor_id}>
              <TD sx={{ fontWeight: 500 }}>{r.doctor_name}</TD>
              <TD align="right">{fmtInt(r.total)}</TD>
              <TD align="right">{fmtInt(r.walk_ins)}</TD>
              <TD align="right">{fmtInt(r.completed)}</TD>
              <TD align="right">{fmtInt(r.cancelled)}</TD>
              <TD align="right">{fmtInt(r.no_show)}</TD>
              <TD align="right">{fmtInt(r.open)}</TD>
            </TR>
          ))}
        </TBody>
        <Foot>
          <tr>
            <TD>Totals</TD>
            <TD align="right">{fmtInt(t.total)}</TD>
            <TD align="right">{fmtInt(t.walk_ins)}</TD>
            <TD align="right">{fmtInt(t.completed)}</TD>
            <TD align="right">{fmtInt(t.cancelled)}</TD>
            <TD align="right">{fmtInt(t.no_show)}</TD>
            <TD align="right">{fmtInt(t.open)}</TD>
          </tr>
        </Foot>
      </Table>
      <Box component="p" sx={{ fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
        Still open: booked, waiting or with the doctor when the report was made.
      </Box>
    </>
  );
}

/* ---------------------------------------------------------------- patients */

function Patients({ data }: { data: PatientsReport }) {
  const t = data.totals;
  const chart: ChartDatum[] = data.rows.map((r) => ({
    key: r.day,
    label: formatDay(r.day),
    axisLabel: dayMonth(r.day),
    value: r.registered,
    display: fmtInt(r.registered),
  }));
  const bySex = [...data.registered_by_sex].sort((a, b) => b.count - a.count);

  return (
    <>
      {chart.length > 1 && (
        <ColumnChart
          title="New registrations per day"
          summary="Patients registered each day of the period."
          data={chart}
          seriesName="Registered"
          integer
        />
      )}
      {data.rows.length === 0 ? (
        <EmptyState title="No days in this period" />
      ) : (
        <Table>
          <Box
            component="caption"
            sx={{
              position: "absolute",
              width: "1px",
              height: "1px",
              p: 0,
              m: "-1px",
              overflow: "hidden",
              clip: "rect(0, 0, 0, 0)",
              whiteSpace: "nowrap",
              border: 0,
            }}
          >
            Patients per day, with totals
          </Box>
          <THead>
            <tr>
              <TH>Day</TH>
              <TH align="right">Registered</TH>
              <TH align="right">Visits</TH>
              <TH align="right">Patients seen</TH>
            </tr>
          </THead>
          <TBody>
            {data.rows.map((r) => (
              <TR key={r.day}>
                <TD>
                  <DayText day={r.day} />
                </TD>
                <TD align="right">{fmtInt(r.registered)}</TD>
                <TD align="right">{fmtInt(r.visits)}</TD>
                <TD align="right">{fmtInt(r.patients_seen)}</TD>
              </TR>
            ))}
          </TBody>
          <Foot>
            <tr>
              <TD>Totals</TD>
              <TD align="right">{fmtInt(t.registered)}</TD>
              <TD align="right">{fmtInt(t.visits)}</TD>
              <TD align="right">{fmtInt(t.patients_seen)}</TD>
            </tr>
          </Foot>
        </Table>
      )}
      <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: { lg: "repeat(2, minmax(0, 1fr))" } }}>
        <Breakdown
          title="Registered by sex"
          head={["Sex", "Patients"]}
          rows={bySex.map((s) => ({
            key: s.key,
            label: sexLabel[s.key as Sex] ?? humanize(s.key),
            values: [fmtInt(s.count)],
          }))}
        />
      </Box>
    </>
  );
}

/* ---------------------------------------------------------------- pharmacy */

function Pharmacy({ data }: { data: PharmacyReport }) {
  const currency = data.currency || config.currency;
  const t = data.totals;
  const chart: ChartDatum[] = [...data.rows]
    .filter((r) => toCents(r.dispensed_value) > 0n)
    .sort((a, b) => {
      const d = toCents(b.dispensed_value) - toCents(a.dispensed_value);
      return d > 0n ? 1 : d < 0n ? -1 : 0;
    })
    .slice(0, 12)
    .map((r) => ({
      key: r.medicine_id,
      label: medicineLabel(r),
      value: toNumber(r.dispensed_value),
      display: formatMoney(r.dispensed_value, currency),
    }));

  const handovers = (
    <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
      <Box component="span" sx={{ fontVariantNumeric: "tabular-nums", color: "text.primary" }}>
        {fmtInt(t.dispensations)}
      </Box>{" "}
      {t.dispensations === 1 ? "handover" : "handovers"} to{" "}
      <Box component="span" sx={{ fontVariantNumeric: "tabular-nums", color: "text.primary" }}>
        {fmtInt(t.patients_served)}
      </Box>{" "}
      {t.patients_served === 1 ? "patient" : "patients"}, billed{" "}
      <MoneyText amount={t.dispensed_value} currency={currency} />.
    </Box>
  );

  if (data.rows.length === 0) {
    return (
      <>
        {handovers}
        <EmptyState title="No stock movements in this period">
          Choose a longer period or another range of days.
        </EmptyState>
      </>
    );
  }

  return (
    <>
      {handovers}
      {chart.length > 1 && (
        <BarListChart
          title="Dispensed value by medicine"
          summary={`In ${currency}. The ${chart.length} highest; the table lists every medicine that moved.`}
          data={chart}
          seriesName="Dispensed value"
        />
      )}
      <Table>
        <Box
          component="caption"
          sx={{
            position: "absolute",
            width: "1px",
            height: "1px",
            p: 0,
            m: "-1px",
            overflow: "hidden",
            clip: "rect(0, 0, 0, 0)",
            whiteSpace: "nowrap",
            border: 0,
          }}
        >
          Stock movements per medicine, with totals
        </Box>
        <THead>
          <tr>
            <TH>Medicine</TH>
            <TH align="right">Received</TH>
            <TH align="right">Dispensed</TH>
            <TH align="right">Returned by patients</TH>
            <TH align="right">Returned to supplier</TH>
            <TH align="right">Count corrections</TH>
            <TH align="right">Written off</TH>
            <TH align="right">Dispensed value</TH>
          </tr>
        </THead>
        <TBody>
          {data.rows.map((r) => (
            <TR key={r.medicine_id}>
              <TD sx={{ fontWeight: 500 }}>{medicineLabel(r)}</TD>
              <TD align="right">{fmtInt(r.received)}</TD>
              <TD align="right">{fmtInt(r.dispensed)}</TD>
              <TD align="right">{fmtInt(r.returned)}</TD>
              <TD align="right">{fmtInt(r.returned_to_supplier)}</TD>
              <TD align="right">{fmtInt(r.adjusted)}</TD>
              <TD align="right">{fmtInt(r.written_off)}</TD>
              <TD align="right">
                <MoneyText amount={r.dispensed_value} currency={currency} />
              </TD>
            </TR>
          ))}
        </TBody>
        <Foot>
          <tr>
            {/* Units differ between medicines, so only the money is totalled (as the API does). */}
            <TD colSpan={7}>Total dispensed value</TD>
            <TD align="right">
              <MoneyText amount={t.dispensed_value} currency={currency} />
            </TD>
          </tr>
        </Foot>
      </Table>
      <Box component="p" sx={{ fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
        Quantities are in each medicine&apos;s own unit (tablets, bottles, vials).
      </Box>
    </>
  );
}
