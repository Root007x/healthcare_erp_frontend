import { z } from "zod";
import type { Medicine, MedicineForm } from "@/api/types";
import { medicineForms } from "@/lib/labels";
import { normaliseAmount } from "@/lib/money";

/** Medicine rules from guide section 8. Text is trimmed before length checks. */
export function makeMedicineSchema() {
  return z.object({
    name: z
      .string()
      .trim()
      .min(2, "Enter the name (at least 2 characters).")
      .max(150, "Keep it under 150 characters."),
    generic_name: z
      .string()
      .trim()
      .refine((v) => v === "" || (v.length >= 2 && v.length <= 150), "2 to 150 characters.")
      .transform((v) => (v === "" ? null : v)),
    // Guide 3.8: prescribing checks it against allergies ("Penicillins", "NSAIDs").
    drug_class: z
      .string()
      .trim()
      .refine((v) => v === "" || (v.length >= 2 && v.length <= 100), "2 to 100 characters.")
      .transform((v) => (v === "" ? null : v)),
    form: z.enum(medicineForms as [MedicineForm, ...MedicineForm[]], { message: "Choose a form." }),
    // Required by the API on create, and it can't be cleared (guide 8: 1 to 50).
    strength: z.string().trim().min(1, "Enter the strength, like 500 mg.").max(50, "Keep it under 50 characters."),
    reorder_level: z
      .string()
      .trim()
      .refine((v) => /^\d{1,7}$/.test(v) && Number(v) <= 1_000_000, "A whole number from 0 to 1,000,000.")
      .transform((v) => Number(v)),
    unit_price: z
      .string()
      .trim()
      .refine((v) => v === "" || normaliseAmount(v) !== null, "Enter an amount with up to two decimals, for example 12.50.")
      .transform((v) => (v === "" ? null : normaliseAmount(v))),
    otc: z.boolean(),
    is_active: z.boolean(),
  });
}

export type MedicineFormInput = z.input<ReturnType<typeof makeMedicineSchema>>;
export type MedicineFormOutput = z.output<ReturnType<typeof makeMedicineSchema>>;

export const MEDICINE_FIELDS = [
  "name",
  "generic_name",
  "drug_class",
  "form",
  "strength",
  "reorder_level",
  "unit_price",
  "otc",
  "is_active",
] as const;

/** Fields a `medicines:manage` user may change; the price needs `medicines:price` (guide 5.2). */
export const CATALOGUE_FIELDS = [
  "name",
  "generic_name",
  "drug_class",
  "form",
  "strength",
  "reorder_level",
  "is_active",
] as const;

export function medicineToForm(m: Medicine): MedicineFormInput {
  return {
    name: m.name,
    generic_name: m.generic_name ?? "",
    drug_class: m.drug_class ?? "",
    form: m.form,
    strength: m.strength,
    reorder_level: String(m.reorder_level),
    unit_price: m.unit_price ?? "",
    otc: m.otc,
    is_active: m.is_active,
  };
}

/** The medicine as the form would output it, to diff against for PATCH. */
export function medicineOriginal(m: Medicine): MedicineFormOutput {
  return {
    name: m.name,
    generic_name: m.generic_name,
    drug_class: m.drug_class,
    form: m.form,
    strength: m.strength,
    reorder_level: m.reorder_level,
    unit_price: m.unit_price === null ? null : normaliseAmount(m.unit_price),
    otc: m.otc,
    is_active: m.is_active,
  };
}
