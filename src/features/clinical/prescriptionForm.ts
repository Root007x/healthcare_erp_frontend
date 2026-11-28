import { z } from "zod";
import type { MedicineForm, Route } from "@/api/types";
import { routeLabel } from "@/lib/labels";

/** The prescribe form's model and rules (guide 3.8, 8). */

export const MAX_ITEMS = 30;

const ROUTES = Object.keys(routeLabel) as Route[];

const itemSchema = z.object({
  medicine_id: z.string().min(1, "Choose a medicine."),
  /** Display only: what the doctor chose, as they read it. Not sent. */
  medicine_label: z.string(),
  medicine_generic: z.string(),
  /** Display only: the chosen medicine's form, for the route default and the quantity hint. */
  medicine_form: z.string(),
  dose: z.string().trim().min(1, "Enter the dose.").max(50, "Keep it under 50 characters."),
  route: z
    .string()
    .refine((v) => (ROUTES as string[]).includes(v), "Choose a route.")
    .transform((v) => v as Route),
  frequency: z.string().trim().min(1, "Enter how often, e.g. 1+0+1.").max(50, "Keep it under 50 characters."),
  duration_days: z
    .string()
    .trim()
    .refine(
      (v) => v === "" || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 365),
      "1 to 365 days, or leave empty for until reviewed.",
    )
    .transform((v) => (v === "" ? null : Number(v))),
  quantity: z
    .string()
    .trim()
    .refine((v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 10000, "1 to 10,000.")
    .transform(Number),
  instructions: z
    .string()
    .trim()
    .max(300, "Keep it under 300 characters.")
    .transform((v) => (v === "" ? null : v)),
});

export const prescribeSchema = z.object({
  items: z
    .array(itemSchema)
    .min(1, "Add at least one medicine.")
    .max(MAX_ITEMS, `Up to ${MAX_ITEMS} medicines on one prescription.`),
  notes: z
    .string()
    .trim()
    .max(1000, "Keep it under 1000 characters.")
    .transform((v) => (v === "" ? null : v)),
});

export type PrescribeInput = z.input<typeof prescribeSchema>;
export type PrescribeOutput = z.output<typeof prescribeSchema>;
export type PrescribeItemInput = PrescribeInput["items"][number];

export const PRESCRIBE_FIELDS = ["items", "notes"] as const;

export const emptyItem = (): PrescribeItemInput => ({
  medicine_id: "",
  medicine_label: "",
  medicine_generic: "",
  medicine_form: "",
  dose: "",
  route: "",
  frequency: "",
  duration_days: "",
  quantity: "",
  instructions: "",
});

/**
 * The route a medicine's form almost always takes. Forms with more than one usual route
 * (injection, infusion, drops) return "" so the doctor has to choose.
 */
export function routeForForm(form: MedicineForm | string | null | undefined): Route | "" {
  switch (form) {
    case "tablet":
    case "capsule":
    case "syrup":
    case "suspension":
    case "powder":
      return "oral";
    case "cream":
    case "ointment":
      return "topical";
    case "inhaler":
      return "inhaled";
    case "suppository":
      return "rectal";
    default:
      return "";
  }
}

const UNIT_DOSE_FORMS = new Set(["tablet", "capsule", "suppository"]);

/**
 * Units for the whole course when it can be counted without guessing: a tablet, capsule
 * or suppository, a dose that is a plain count ("1", "2 tablets"), a frequency like
 * "1+0+1" and a number of days. Anything else returns null (no suggestion).
 */
export function suggestedQuantity(item: {
  medicine_form?: string;
  dose?: string;
  frequency?: string;
  duration_days?: string;
}): number | null {
  if (!item.medicine_form || !UNIT_DOSE_FORMS.has(item.medicine_form)) return null;
  const dose = /^(\d{1,2})(\s*(tab|tabs|tablet|tablets|cap|caps|capsule|capsules|suppository|suppositories))?$/i.exec(
    (item.dose ?? "").trim(),
  );
  const freq = (item.frequency ?? "").trim();
  const days = (item.duration_days ?? "").trim();
  if (!dose || !/^\d+(\+\d+)*$/.test(freq) || !/^\d+$/.test(days)) return null;
  const perDay = freq.split("+").reduce((s, n) => s + Number(n), 0);
  const n = Number(dose[1]) * perDay * Number(days);
  return n >= 1 && n <= 10000 ? n : null;
}
