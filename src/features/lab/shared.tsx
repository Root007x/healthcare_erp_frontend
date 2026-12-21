"use client";

import type { ImagingItemStatus, LabItemStatus, LabParameter, LabRange, LabValue, ResultFlag } from "@/api/types";
import { StatusMark, type Tone } from "@/components/ui";
import { imagingItemStatusLabel, labAgeUnitLabel, labItemStatusLabel, resultFlagLabel } from "@/lib/labels";
import Box from "@mui/material/Box";

/** "12", "12.5": lab numbers as the server sends them, never rounded. */
export const labNumber = (n: number) => String(n);

/** "12 – 17", "below 15", "at least 1": a pair of limits as words. */
export function limitsText(low: number | null, high: number | null): string | null {
  if (low != null && high != null) return `${labNumber(low)} – ${labNumber(high)}`;
  if (high != null) return `up to ${labNumber(high)}`;
  if (low != null) return `at least ${labNumber(low)}`;
  return null;
}

/** The reference a value was judged against: the text when there is one, else the limits. */
export function referenceOf(v: Pick<LabValue, "reference_low" | "reference_high" | "reference_text">): string {
  return v.reference_text ?? limitsText(v.reference_low, v.reference_high) ?? "";
}

/** "Male, 12 years and over", "Under 30 days", "Female": who a range applies to. */
export function rangeWho(r: LabRange): string {
  const sex = r.sex === "male" ? "Male" : r.sex === "female" ? "Female" : null;
  const unit = labAgeUnitLabel[r.age_unit].toLowerCase();
  let age: string | null = null;
  if (r.age_to != null && r.age_from > 0) age = `${r.age_from} to under ${r.age_to} ${unit}`;
  else if (r.age_to != null) age = `under ${r.age_to} ${unit}`;
  else if (r.age_from > 0) age = `${r.age_from} ${unit} and over`;
  const text = [sex, age].filter(Boolean).join(", ");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "Everyone";
}

/** The parameter's default reference, as the catalogue lists it. */
export function parameterReference(p: LabParameter): string {
  return p.reference_text ?? limitsText(p.reference_low, p.reference_high) ?? "None";
}

const itemTone: Record<LabItemStatus, Tone> = {
  ordered: "neutral",
  collected: "marker",
  entered: "caution",
  verified: "calm",
  cancelled: "muted",
};

export function LabItemStatusMark({ status }: { status: LabItemStatus }) {
  return <StatusMark tone={itemTone[status]}>{labItemStatusLabel[status]}</StatusMark>;
}

const imagingTone: Record<ImagingItemStatus, Tone> = {
  ordered: "neutral",
  performed: "marker",
  reported: "caution",
  signed: "calm",
  cancelled: "muted",
};

export function ImagingItemStatusMark({ status }: { status: ImagingItemStatus }) {
  return <StatusMark tone={imagingTone[status]}>{imagingItemStatusLabel[status]}</StatusMark>;
}

/**
 * A result flag that never relies on colour alone: the word ("High", "Low") always
 * shows next to an out-of-range value; normal values get no mark.
 */
export function FlagMark({ flag }: { flag: ResultFlag | null }) {
  if (flag !== "low" && flag !== "high") return null;
  return (
    <Box
      component="span"
      sx={{
        ml: 1,
        px: 0.75,
        py: 0.125,
        borderRadius: "4px",
        bgcolor: "error.container",
        color: "error.onContainer",
        typography: "caption",
        fontWeight: 600,
        whiteSpace: "nowrap",
      }}
    >
      {resultFlagLabel[flag]}
    </Box>
  );
}
