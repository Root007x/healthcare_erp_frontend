"use client";

import NextLink from "next/link";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import MuiIconButton from "@mui/material/IconButton";
import MuiLink from "@mui/material/Link";
import type { SxProps, Theme } from "@mui/material/styles";
import ContentCopyRounded from "@mui/icons-material/ContentCopyRounded";
import { toast } from "sonner";
import type { AppointmentStatus, InvoiceStatus, Sex } from "@/api/types";
import { visuallyHidden } from "@/theme/visuallyHidden";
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
import { formatMoney, toCents } from "@/lib/money";
import { ageText, formatDateTime, formatDay, formatTime } from "@/lib/time";

type Sx = { sx?: SxProps<Theme> };
const list = (sx?: SxProps<Theme>) => (Array.isArray(sx) ? sx : sx ? [sx] : []);
const tabular = { fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" } as const;

/**
 * Identifiers (P-000123, INV-000042, LOT-0001, J45.909) are set in the Mono cut so
 * similar glyphs can't be confused, and are never truncated. Short ones stay on one
 * line; a long one (a UUID) may wrap, so it never pushes a phone screen sideways.
 */
const LONG_IDENT = 20;

function identSx(text: string) {
  return text.length > LONG_IDENT
    ? { typography: "mono", whiteSpace: "normal", wordBreak: "break-all", minWidth: 0 }
    : { typography: "mono" };
}

export function Ident({ children, copy, className, sx }: { children: string; copy?: boolean; className?: string } & Sx) {
  if (!copy)
    return (
      <Box component="span" className={className} sx={[identSx(children), ...list(sx)]}>
        {children}
      </Box>
    );
  return (
    <Box
      component="span"
      className={className}
      sx={[{ display: "inline-flex", alignItems: "center", gap: 0.25, maxWidth: "100%" }, ...list(sx)]}
    >
      <Box component="span" sx={identSx(children)}>
        {children}
      </Box>
      <MuiIconButton
        size="small"
        onClick={(e) => {
          e.stopPropagation();
          void navigator.clipboard?.writeText(children).then(() => toast(`Copied ${children}`));
        }}
        sx={{ my: -0.75, p: 0.5, flexShrink: 0, color: "text.muted", "&:hover": { color: "text.primary" } }}
        aria-label={`Copy ${children}`}
        title="Copy"
      >
        <ContentCopyRounded sx={{ fontSize: 14 }} aria-hidden />
      </MuiIconButton>
    </Box>
  );
}

export type Tone = "neutral" | "scrub" | "marker" | "alert" | "caution" | "calm" | "muted";

/** The dot (the tone's strong colour) and the chip's fill (its container). */
const toneColors: Record<Tone, { dot: string; fill: string }> = {
  neutral: { dot: "text.secondary", fill: "surfaces.container" },
  scrub: { dot: "primary.main", fill: "primary.container" },
  marker: { dot: "marker.ink", fill: "marker.container" },
  alert: { dot: "error.main", fill: "error.container" },
  caution: { dot: "warning.main", fill: "warning.container" },
  calm: { dot: "info.main", fill: "info.container" },
  muted: { dot: "outline.strong", fill: "surfaces.low" },
};

/**
 * Status is text first: a small tonal chip with a dot plus the word, never colour alone.
 * Rendered as a <span>, so it fits inside a sentence or a <p>.
 */
export function StatusMark({ tone, children, className, sx }: { tone: Tone; children: string; className?: string } & Sx) {
  const c = toneColors[tone];
  return (
    <Chip
      component="span"
      size="small"
      className={className}
      label={children}
      icon={<Box component="span" aria-hidden sx={{ width: 8, height: 8, borderRadius: "2px", bgcolor: c.dot, flexShrink: 0 }} />}
      sx={[
        {
          height: 24,
          bgcolor: c.fill,
          color: tone === "muted" ? "text.muted" : "text.primary",
          fontSize: "0.8125rem",
          fontWeight: 500,
          verticalAlign: "middle",
          "& .MuiChip-icon": { ml: "8px", mr: "-2px" },
          "& .MuiChip-label": { px: "8px" },
        },
        ...list(sx),
      ]}
    />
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
  awaiting_payer: "calm",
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
    <Box component="span" sx={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-start", gap: 0.5 }}>
      {states.map((s) => (
        <StatusMark key={s} tone={stockTone[s]}>
          {stockStatusLabel[s]}
        </StatusMark>
      ))}
    </Box>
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
  sx,
}: {
  patient: PatientIdentityFields;
  size?: "sm" | "md" | "lg";
  /** Copy button on the number (default true). */
  copy?: boolean;
  href?: string;
  heading?: "h2" | "h3";
  className?: string;
} & Sx) {
  const today = useHospitalToday();
  const details = [
    patient.sex && patient.sex !== "unknown" ? sexLabel[patient.sex] : null,
    ageText(patient, today),
    patient.phone || null,
  ].filter((d): d is string => !!d);
  const sm = size === "sm";
  const block = !sm && heading;
  return (
    <Box
      component={block ? "div" : "span"}
      className={className}
      sx={[{ display: sm ? "inline" : "block", minWidth: 0, color: "text.primary" }, ...list(sx)]}
    >
      <Box
        component={block ? "div" : "span"}
        sx={{
          display: block ? "flex" : "inline-flex",
          flexWrap: "wrap",
          alignItems: "baseline",
          columnGap: 1,
          ...(size === "md" && { fontSize: "0.95rem" }),
          ...(size === "lg" && { fontSize: "1.35rem", lineHeight: "1.8rem" }),
        }}
      >
        <Box component={block ? heading : "span"} sx={{ m: 0, font: "inherit", fontWeight: 500 }}>
          {href ? (
            <MuiLink component={NextLink} href={href} color="inherit" underline="hover">
              {patient.full_name}
            </MuiLink>
          ) : (
            patient.full_name
          )}
        </Box>
        <Ident copy={copy} sx={{ color: "text.secondary", fontSize: size === "lg" ? "0.95rem" : "0.875rem" }}>
          {patient.patient_number}
        </Ident>
      </Box>
      {details.length > 0 && (
        <Box
          component="span"
          sx={{ ...tabular, whiteSpace: "normal", typography: "body2", color: "text.secondary", ...(sm ? { ml: 1, display: "inline" } : { mt: 0.25, display: "block" }) }}
        >
          {details.map((d, i) => (
            <span key={d}>
              {i > 0 && (
                <Box component="span" aria-hidden sx={{ color: "text.muted" }}>
                  {" "}
                  ·{" "}
                </Box>
              )}
              {i > 0 && (
                <Box component="span" sx={visuallyHidden}>
                  ,{" "}
                </Box>
              )}
              {d}
            </span>
          ))}
        </Box>
      )}
    </Box>
  );
}

const dash = (
  <Box component="span" sx={{ color: "text.muted" }}>
    –
  </Box>
);

/**
 * Money in tabular figures. A negative amount is red (rule 12: nothing else makes money
 * red). `owed` marks an amount still to be paid (a balance due): above zero it takes the
 * caution tone; zero stays in the body colour, so "nothing owed" reads as calm.
 */
export function MoneyText({
  amount,
  currency,
  className,
  strong,
  owed,
  sx,
}: {
  amount: string | null | undefined;
  currency?: string;
  className?: string;
  strong?: boolean;
  owed?: boolean;
} & Sx) {
  if (amount === null || amount === undefined) return dash;
  const cents = toCents(amount);
  return (
    <Box
      component="span"
      className={className}
      sx={[
        tabular,
        !!strong && { fontWeight: 500 },
        cents < 0n && { color: "error.main" },
        !!owed && cents > 0n && { color: "warning.main" },
        ...list(sx),
      ]}
    >
      {formatMoney(amount, currency)}
    </Box>
  );
}

export function DateTimeText({ iso, mode = "datetime" }: { iso: string | null | undefined; mode?: "datetime" | "time" }) {
  if (!iso) return dash;
  return (
    <Box component="time" dateTime={iso} sx={tabular}>
      {mode === "time" ? formatTime(iso) : formatDateTime(iso)}
    </Box>
  );
}

export function DayText({ day, long }: { day: string | null | undefined; long?: boolean }) {
  if (!day) return dash;
  return (
    <Box component="time" dateTime={day} sx={tabular}>
      {formatDay(day, long ? "long" : "short")}
    </Box>
  );
}

export function Person({ person }: { person: { full_name: string | null; email?: string } | null | undefined }) {
  if (!person)
    return (
      <Box component="span" sx={{ color: "text.muted" }}>
        System
      </Box>
    );
  return <span>{person.full_name || person.email || "Unnamed"}</span>;
}
