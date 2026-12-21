"use client";

import type { BodySide, ImagingItemStatus, PatientSummary } from "@/api/types";
import { StatusMark, type Tone } from "@/components/ui";
import { bodySideLabel, imagingItemStatusLabel } from "@/lib/labels";
import { useHospitalToday } from "@/lib/hooks";

const itemTone: Record<ImagingItemStatus, Tone> = {
  ordered: "neutral",
  performed: "marker",
  reported: "caution",
  signed: "calm",
  cancelled: "muted",
};

export function ImagingItemStatusMark({ status }: { status: ImagingItemStatus }) {
  return <StatusMark tone={itemTone[status]}>{imagingItemStatusLabel[status]}</StatusMark>;
}

/** "X-ray knee AP and lateral, left": the exam as ordered, with its side. */
export function examLabel(name: string, side: BodySide | null): string {
  return side ? `${name}, ${bodySideLabel[side].toLowerCase()}` : name;
}

/** Whole years between a birth date and a day (both YYYY-MM-DD). */
function yearsOld(born: string, on: string): number {
  const [by, bm, bd] = born.split("-").map(Number);
  const [oy, om, od] = on.split("-").map(Number);
  return oy - by - (om < bm || (om === bm && od < bd) ? 1 : 0);
}

/**
 * Whether to ask about pregnancy before an exam that uses radiation (guide 3.16 step 3):
 * a patient who isn't male, aged 10 to 55, or of unknown age. The order's patient
 * summary doesn't say whether the birth date is an estimate, so this asks over the
 * wider band (5 to 60) the server uses for estimates: asking too often is safe, and
 * the server still refuses if the question was needed and not asked.
 */
export function useAsksAboutPregnancy(patient: Pick<PatientSummary, "sex" | "date_of_birth">): boolean {
  const today = useHospitalToday();
  if (patient.sex === "male") return false;
  if (!patient.date_of_birth) return true;
  const age = yearsOld(patient.date_of_birth, today);
  return age >= 5 && age <= 60;
}
