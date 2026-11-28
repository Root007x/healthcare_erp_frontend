"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { RotateCw } from "lucide-react";
import type { AppointmentStatus, Dashboard } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import { Button, ButtonLink, ErrorNotice, LoadingBlock, MoneyText } from "@/components/ui";
import { config } from "@/config";
import { cn } from "@/lib/cn";
import { useHospitalToday, useMeasuredWidth } from "@/lib/hooks";
import { appointmentStatusLabel } from "@/lib/labels";
import { formatDay, formatTime } from "@/lib/time";
import { useDashboard } from "./api";

export function DashboardPage() {
  return (
    <Guard all={["reports:operational"]}>
      <DaySheet />
    </Guard>
  );
}

const intFmt = new Intl.NumberFormat(config.locale);

/**
 * Status tones from DESIGN.md. Text inside a block is white or near-black by the fill's
 * luminance; identity is never colour alone (the legend names every status with its count).
 */
const STATUS_ORDER: AppointmentStatus[] = [
  "scheduled",
  "checked_in",
  "in_consultation",
  "completed",
  "no_show",
  "cancelled",
];

const STATUS_FILL: Record<AppointmentStatus, { fill: string; text: string }> = {
  scheduled: { fill: "bg-calm", text: "text-white" },
  checked_in: { fill: "bg-caution", text: "text-white" },
  in_consultation: { fill: "bg-marker", text: "text-ink" },
  completed: { fill: "bg-scrub", text: "text-white" },
  no_show: { fill: "bg-alert", text: "text-white" },
  cancelled: { fill: "bg-rule-strong", text: "text-ink" },
};

function DaySheet() {
  const { can } = useAuth();
  const { data, error, isPending, isFetching, refetch, dataUpdatedAt } = useDashboard();
  const today = useHospitalToday(data?.today);

  if (isPending) return <LoadingBlock label="Preparing today's sheet" />;
  if (!data) return <ErrorNotice error={error} onRetry={() => refetch()} />;

  const showAppointments = can("appointments:read");

  return (
    <div className="mx-auto max-w-3xl">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-[-0.01em] text-ink">
            <time dateTime={today}>{formatDay(today, "long")}</time>
          </h1>
          <p className="mt-1 text-sm text-ink-2">
            Today at the hospital. Updates every minute
            {dataUpdatedAt ? (
              <>
                ; last at <span className="tabular">{formatTime(new Date(dataUpdatedAt).toISOString())}</span>
              </>
            ) : null}
            .
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {showAppointments && (
            <>
              <ButtonLink href="/queue">Queue board</ButtonLink>
              <ButtonLink href={`/appointments?date=${today}`}>Today&apos;s appointments</ButtonLink>
            </>
          )}
          <Button
            variant="ghost"
            icon={<RotateCw className="size-4" aria-hidden />}
            onClick={() => refetch()}
            loading={isFetching}
          >
            Refresh
          </Button>
        </div>
      </header>

      {error && <ErrorNotice error={error} onRetry={() => refetch()} compact className="mb-4" />}

      <article
        aria-label={`Day sheet for ${formatDay(today, "long")}`}
        className="divide-y divide-rule rounded-lg border border-rule bg-surface"
      >
        <SheetPart title="Appointments">
          <AppointmentsBar counts={data.appointments_by_status} />
        </SheetPart>
        <SheetPart title="Right now and so far today">
          <Ledger>
            <LedgerRow label="Waiting now" value={data.waiting} />
            <LedgerRow label="With a doctor now" value={data.in_consultation} />
            <LedgerRow label="New patients registered" value={data.new_patients} />
            <LedgerRow
              label="Medicines low on stock"
              value={data.low_stock_medicines}
              href={can("pharmacy:read") ? "/pharmacy?view=low" : undefined}
            />
            <LedgerRow
              label="Batches expiring soon"
              value={data.expiring_batches}
              href={can("pharmacy:read") ? "/pharmacy?view=expiring" : undefined}
            />
          </Ledger>
        </SheetPart>
        {data.money && <MoneyPart money={data.money} />}
      </article>
    </div>
  );
}

function SheetPart({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="px-4 py-4 sm:px-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-lg font-semibold text-ink">{title}</h2>
        {note && <p className="text-sm text-ink-3">{note}</p>}
      </div>
      {children}
    </section>
  );
}

/* ------------------------------------------------------ appointments bar */

function AppointmentsBar({ counts }: { counts: Dashboard["appointments_by_status"] }) {
  const [ref, width] = useMeasuredWidth<HTMLDivElement>();
  const parts = STATUS_ORDER.map((s) => ({ status: s, count: counts[s] ?? 0 }));
  const total = parts.reduce((n, p) => n + p.count, 0);
  const present = parts.filter((p) => p.count > 0);
  const share = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const summary = parts.map((p) => `${appointmentStatusLabel[p.status]} ${p.count}`).join(", ");

  return (
    <div ref={ref}>
      <p className="mb-3 text-sm text-ink-2">
        <span className="tabular font-medium text-ink">{intFmt.format(total)}</span>{" "}
        {total === 1 ? "appointment" : "appointments"} on today&apos;s list
      </p>

      {total === 0 ? (
        <p className="rounded-md bg-paper px-3 py-2 text-sm text-ink-2">No appointments for today yet.</p>
      ) : (
        <div
          role="img"
          aria-label={`Appointments today by status: ${summary}.`}
          className="flex h-7 w-full gap-[2px]"
        >
          {present.map((p) => {
            // Usable width after the 2px gaps between blocks.
            const px = ((width - 2 * (present.length - 1)) * p.count) / total;
            const text = intFmt.format(p.count);
            const fits = px >= text.length * 8 + 14;
            const tone = STATUS_FILL[p.status];
            return (
              <div
                key={p.status}
                className={cn("flex min-w-[3px] items-center rounded-[4px]", fits && "px-1.5", tone.fill, tone.text)}
                style={{ flexGrow: p.count, flexBasis: 0 }}
                title={`${appointmentStatusLabel[p.status]}: ${text} (${share(p.count)}%)`}
              >
                {fits && <span className="tabular text-sm font-medium">{text}</span>}
              </div>
            );
          })}
        </div>
      )}

      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm" aria-label="Legend">
        {parts.map((p) => (
          <li key={p.status} className={cn("inline-flex items-center gap-1.5", p.count === 0 && "text-ink-3")}>
            <span
              className={cn("size-2.5 shrink-0 rounded-[2px]", STATUS_FILL[p.status].fill, p.count === 0 && "opacity-50")}
              aria-hidden
            />
            <span>{appointmentStatusLabel[p.status]}</span>
            <span className="tabular font-medium text-ink">{intFmt.format(p.count)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ----------------------------------------------------------- ruled ledger */

function Ledger({ children }: { children: ReactNode }) {
  return <dl className="divide-y divide-rule">{children}</dl>;
}

function LedgerRow({ label, value, href }: { label: string; value: ReactNode; href?: string }) {
  return (
    <div className="flex items-baseline gap-3 py-2.5 first:pt-0 last:pb-0">
      <dt className="shrink-0 text-ink-2">
        {href ? (
          <Link href={href} className="text-ink underline decoration-rule-strong underline-offset-4 hover:decoration-ink">
            {label}
          </Link>
        ) : (
          label
        )}
      </dt>
      <span aria-hidden className="min-w-6 flex-1 -translate-y-1 border-b border-dotted border-rule-strong" />
      <dd className="tabular text-lg font-medium text-ink">
        {typeof value === "number" ? intFmt.format(value) : value}
      </dd>
    </div>
  );
}

/* ------------------------------------------------------------------ money */

function MoneyPart({ money }: { money: NonNullable<Dashboard["money"]> }) {
  const c = money.currency;
  return (
    <SheetPart title="Money today" note={`In ${c}`}>
      <Ledger>
        <LedgerRow label="Invoiced" value={<MoneyText amount={money.invoiced} currency={c} />} />
        <LedgerRow label="Collected" value={<MoneyText amount={money.collected} currency={c} />} />
        <LedgerRow label="Refunded" value={<MoneyText amount={money.refunded} currency={c} />} />
        <LedgerRow label="Net collected" value={<MoneyText amount={money.net_collected} currency={c} strong />} />
        {money.outstanding !== undefined && (
          <LedgerRow label="Outstanding" value={<MoneyText amount={money.outstanding} currency={c} />} />
        )}
      </Ledger>
      <p className="mt-3 text-xs text-ink-3">Net collected is what was collected minus what was refunded.</p>
    </SheetPart>
  );
}
