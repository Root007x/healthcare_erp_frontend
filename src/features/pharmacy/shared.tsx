"use client";

import type { MedicineRef } from "@/api/types";
import { StatusMark } from "@/components/ui";
import { medicineFormLabel } from "@/lib/labels";
import { daysBetween } from "@/lib/time";
import Box from "@mui/material/Box";
import type { SxProps, Theme } from "@mui/material/styles";

export const MONEY_HINT = "Up to two decimals, for example 12.50.";

/** Whole units, grouped for reading ("1,200"). */
export function qty(n: number) {
  return n.toLocaleString();
}

/** A ledger quantity with its sign: "+500", "−20" (true minus sign). */
export function signedQty(n: number) {
  if (n > 0) return `+${qty(n)}`;
  if (n < 0) return `−${qty(-n)}`;
  return "0";
}

/** "Paracetamol 500 mg" with the form and generic name as quieter text. */
export function MedicineName({
  medicine,
  generic = true,
  className,
  sx,
}: {
  medicine: MedicineRef;
  generic?: boolean;
  className?: string;
  sx?: SxProps<Theme>;
}) {
  const extra = [medicine.form ? medicineFormLabel(medicine.form) : null, generic ? medicine.generic_name : null]
    .filter(Boolean)
    .join(", ");
  return (
    <Box component="span" className={className} sx={sx}>
      <Box component="span" sx={{ fontWeight: 500 }}>
        {medicine.name}
        {medicine.strength ? ` ${medicine.strength}` : ""}
      </Box>
      {extra && (
        <Box
          component="span"
          sx={{ ml: 0.75, fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 400, color: "text.secondary" }}
        >
          {extra}
        </Box>
      )}
    </Box>
  );
}

/** A batch counts as expired on its expiry date (guide 3.10). */
export function isExpired(expiryDate: string, today: string) {
  return expiryDate <= today;
}

export function daysLeftLabel(daysLeft: number) {
  if (daysLeft < -1) return `Expired ${-daysLeft} days ago`;
  if (daysLeft === -1) return "Expired yesterday";
  if (daysLeft === 0) return "Expired today";
  if (daysLeft === 1) return "1 day left";
  return `${daysLeft} days left`;
}

/** Expiry status for a batch: alert once expired, caution within the warning window. */
export function ExpiryMark({
  expiryDate,
  today,
  daysLeft,
  warnWithin = 90,
  className,
  sx,
}: {
  expiryDate: string;
  today: string;
  daysLeft?: number;
  warnWithin?: number;
  className?: string;
  sx?: SxProps<Theme>;
}) {
  const left = daysLeft ?? daysBetween(today, expiryDate);
  if (left <= 0 || isExpired(expiryDate, today)) {
    return (
      <StatusMark tone="alert" className={className} sx={sx}>
        {daysLeftLabel(Math.min(left, 0))}
      </StatusMark>
    );
  }
  if (left <= warnWithin) {
    return (
      <StatusMark tone="caution" className={className} sx={sx}>
        {daysLeftLabel(left)}
      </StatusMark>
    );
  }
  return (
    <Box
      component="span"
      className={className}
      sx={[{ typography: "body2", color: "text.muted" }, ...(Array.isArray(sx) ? sx : sx ? [sx] : [])]}
    >
      {daysLeftLabel(left)}
    </Box>
  );
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const UUID_AT_END = new RegExp(`(${UUID.source})$`, "i");

/**
 * Reads a prescription id from what was typed, scanned or pasted: a bare id, or a link
 * ending in the id (query string, fragment and trailing slashes are ignored).
 */
export function parsePrescriptionId(input: string): string | null {
  let v = input.trim();
  if (!v) return null;
  v = v.replace(/[?#].*$/, "").replace(/\/+$/, "");
  const m = UUID_AT_END.exec(v);
  return m ? m[1].toLowerCase() : null;
}
