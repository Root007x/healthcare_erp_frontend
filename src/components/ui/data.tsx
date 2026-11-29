"use client";

import Link from "next/link";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import type { AppointmentStatus, InvoiceStatus, Sex } from "@/api/types";
import { cn } from "@/lib/cn";
import { useHospitalToday } from "@/lib/hooks";
import {
  activeStatusLabel,
  appointmentStatusLabel,
  invoiceStatusLabel,
  sexLabel,
  stockStatusesOf,
  stockStatusLabel,
  type StockStatus,
} from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { ageText, formatDateTime, formatDay, formatTime } from "@/lib/time";

/**
 * Identifiers (P-000123, INV-000042, LOT-0001, J45.909) are set in the Mono cut so
 * similar glyphs can't be confused, and are never truncated.
 */
export function Ident({ children, copy, className }: { children: string; copy?: boolean; className?: string }) {
  if (!copy) return <span className={cn("ident", className)}>{children}</span>;
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)}>
      <span className="ident">{children}</span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          void navigator.clipboard?.writeText(children).then(() => toast(`Copied ${children}`));
        }}
        className="-my-1 inline-flex size-6 shrink-0 items-center justify-center rounded text-ink-3 hover:bg-paper-2 hover:text-ink"
        aria-label={`Copy ${children}`}
        title="Copy"
      >
        <Copy className="size-3.5" aria-hidden />
      </button>
    </span>
  );
}

export type Tone = "neutral" | "scrub" | "marker" | "alert" | "caution" | "calm" | "muted";

const dot: Record<Tone, string> = {
  neutral: "bg-ink-2",
  scrub: "bg-scrub",
  marker: "bg-marker-ink",
  alert: "bg-alert",
  caution: "bg-caution",
  calm: "bg-calm",
  muted: "bg-rule-strong",
};

/** Status is text first: a small mark plus the word, never colour alone. */
export function StatusMark({ tone, children, className }: { tone: Tone; children: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-sm", tone === "muted" && "text-ink-3", className)}>
      <span className={cn("size-2 shrink-0 rounded-[2px]", dot[tone])} aria-hidden />
      {children}
    </span>
  );
}

export const appointmentTone: Record<AppointmentStatus, Tone> = {
  scheduled: "calm",
  checked_in: "caution",
  in_consultation: "marker",
  completed: "scrub",
  cancelled: "muted",
  no_show: "alert",
};

export function AppointmentStatusMark({ status }: { status: AppointmentStatus }) {
  return <StatusMark tone={appointmentTone[status]}>{appointmentStatusLabel[status]}</StatusMark>;
}

export const invoiceTone: Record<InvoiceStatus, Tone> = {
  unpaid: "alert",
  partially_paid: "caution",
  paid: "scrub",
  void: "muted",
};

export function InvoiceStatusMark({ status }: { status: InvoiceStatus }) {
  return <StatusMark tone={invoiceTone[status]}>{invoiceStatusLabel[status]}</StatusMark>;
}

/** Departments, specializations, services, medicines, staff: one wording everywhere. */
export function ActiveStatusMark({ active }: { active: boolean }) {
  return <StatusMark tone={active ? "scrub" : "muted"}>{activeStatusLabel(active)}</StatusMark>;
}

const stockTone: Record<StockStatus, Tone> = {
  in_stock: "scrub",
  low: "caution",
  out: "alert",
  expired_on_shelf: "alert",
};

/**
 * A medicine's stock state, one wording everywhere (guide 3.10). A row can be low and
 * carry expired units at once, so this may show two marks, most urgent first.
 * `only` narrows it to the states a view is about (the low-stock list shows out/low).
 */
export function StockStatusMark({
  row,
  only,
}: {
  row: { usable: number; expired: number; low: boolean };
  only?: StockStatus[];
}) {
  const states = stockStatusesOf(row).filter((s) => !only || only.includes(s));
  if (states.length === 0) return null;
  if (states.length === 1) return <StatusMark tone={stockTone[states[0]]}>{stockStatusLabel[states[0]]}</StatusMark>;
  return (
    <span className="flex flex-col gap-1">
      {states.map((s) => (
        <StatusMark key={s} tone={stockTone[s]}>
          {stockStatusLabel[s]}
        </StatusMark>
      ))}
    </span>
  );
}

export interface PatientIdentityFields {
  full_name: string;
  patient_number: string;
  sex?: Sex | null;
  /** The API's age in whole years, when the response has it. */
  age?: number | null;
  date_of_birth?: string | null;
  dob_is_estimated?: boolean | null;
  phone?: string | null;
}

/**
 * Who the patient is, at the moment of action (booking, check-in, prescribing, taking
 * payment, dispensing, calling in): name, number, sex, age and phone. Missing fields are
 * left out, so name and number alone render as one clean line. Renders phrasing content
 * only (unless `heading` is set), so it fits inside a dialog description (a <p>).
 *
 * `sm`: one line. `md`: name and number, details below. `lg`: the same with a larger
 * name, for the one patient a screen is about (the queue's "with the doctor now").
 * `href` makes the name a link. `heading` (md/lg) sets the name in that heading element
 * and keeps the number and its copy button outside it.
 */
export function PatientIdentity({
  patient,
  size = "md",
  copy = true,
  href,
  heading,
  className,
}: {
  patient: PatientIdentityFields;
  size?: "sm" | "md" | "lg";
  /** Copy button on the number (default true). */
  copy?: boolean;
  href?: string;
  heading?: "h2" | "h3";
  className?: string;
}) {
  const today = useHospitalToday();
  const details = [
    patient.sex && patient.sex !== "unknown" ? sexLabel[patient.sex] : null,
    ageText(patient, today),
    patient.phone || null,
  ].filter((d): d is string => !!d);
  const sm = size === "sm";
  const block = !sm && heading;
  const Outer = block ? "div" : "span";
  const Row = block ? "div" : "span";
  const Name = block ? heading : "span";
  return (
    <Outer className={cn(sm ? "inline" : "block", "min-w-0 text-ink", className)}>
      <Row
        className={cn(
          block ? "flex" : "inline-flex",
          "flex-wrap items-baseline gap-x-2",
          size === "md" && "text-base",
          size === "lg" && "text-xl",
        )}
      >
        <Name className="font-semibold">
          {href ? (
            <Link href={href} className="hover:underline">
              {patient.full_name}
            </Link>
          ) : (
            patient.full_name
          )}
        </Name>
        <Ident copy={copy} className={cn("text-ink-2", size === "lg" ? "text-base" : "text-sm")}>
          {patient.patient_number}
        </Ident>
      </Row>
      {details.length > 0 && (
        <span className={cn("tabular text-sm text-ink-2", sm ? "ml-2 inline" : "mt-0.5 block")}>
          {details.map((d, i) => (
            <span key={d}>
              {i > 0 && <span aria-hidden className="text-ink-3"> · </span>}
              {i > 0 && <span className="sr-only">, </span>}
              {d}
            </span>
          ))}
        </span>
      )}
    </Outer>
  );
}

export function MoneyText({
  amount,
  currency,
  className,
  strong,
}: {
  amount: string | null | undefined;
  currency?: string;
  className?: string;
  strong?: boolean;
}) {
  if (amount === null || amount === undefined) return <span className="text-ink-3">–</span>;
  const negative = amount.trim().startsWith("-");
  return (
    <span className={cn("tabular whitespace-nowrap", strong && "font-semibold", negative && "text-alert", className)}>
      {formatMoney(amount, currency)}
    </span>
  );
}

export function DateTimeText({ iso, mode = "datetime" }: { iso: string | null | undefined; mode?: "datetime" | "time" }) {
  if (!iso) return <span className="text-ink-3">–</span>;
  return (
    <time dateTime={iso} className="tabular whitespace-nowrap">
      {mode === "time" ? formatTime(iso) : formatDateTime(iso)}
    </time>
  );
}

export function DayText({ day, long }: { day: string | null | undefined; long?: boolean }) {
  if (!day) return <span className="text-ink-3">–</span>;
  return (
    <time dateTime={day} className="tabular whitespace-nowrap">
      {formatDay(day, long ? "long" : "short")}
    </time>
  );
}

export function Person({ person }: { person: { full_name: string | null; email?: string } | null | undefined }) {
  if (!person) return <span className="text-ink-3">System</span>;
  return <span>{person.full_name || person.email || "Unnamed"}</span>;
}
