import type { MedicineRef, PrescriptionItem } from "@/api/types";
import { medicineFormLabel, routeLabel } from "./labels";

/** "Amoxicillin 500 mg Capsule": name, strength and form, as prescribers and pharmacists read it. */
export function medicineLabel(m: Pick<MedicineRef, "name" | "strength" | "form">) {
  return [m.name, m.strength, m.form ? medicineFormLabel(m.form) : null].filter(Boolean).join(" ");
}

/** "1 day", "5 days", or "Until reviewed" when the prescription has no end. */
export function durationText(days: number | null | undefined) {
  if (days === null || days === undefined) return "Until reviewed";
  return days === 1 ? "1 day" : `${days} days`;
}

/** "500 mg, Oral, 1+0+1, for 5 days": how to take one prescribed medicine. */
export function formatDosage(item: Pick<PrescriptionItem, "dose" | "route" | "frequency" | "duration_days">) {
  return [
    item.dose,
    routeLabel[item.route] ?? item.route,
    item.frequency,
    item.duration_days ? `for ${durationText(item.duration_days)}` : "until reviewed",
  ].join(", ");
}
