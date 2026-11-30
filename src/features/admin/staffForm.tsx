"use client";

import { z } from "zod";
import type { ReactNode } from "react";
import type { EmploymentType } from "@/api/types";
import { Checkbox } from "@/components/ui";
import { MED_REG, PHONE_STAFF } from "@/lib/forms";
import Box from "@mui/material/Box";

/** Shared pieces of the staff forms (guide section 8, "Structure and staff"). */

export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters.`)
    .transform((v) => (v === "" ? null : v));

export const staffBaseShape = {
  full_name: z.string().trim().min(2, "Enter the full name (2 to 200 characters).").max(200, "2 to 200 characters."),
  employment_type: z.string().transform((v) => (v === "" ? null : (v as EmploymentType))),
  designation: optionalText(100),
  phone: z
    .string()
    .trim()
    .refine(
      (v) => v === "" || PHONE_STAFF.test(v),
      "3 to 30 digits, spaces, brackets or dashes, optionally starting with +.",
    )
    .transform((v) => (v === "" ? null : v)),
  email: z
    .string()
    .trim()
    .refine((v) => v === "" || z.string().email().safeParse(v).success, "Enter a valid email address.")
    .transform((v) => (v === "" ? null : v.toLowerCase())),
  department_id: z.string().transform((v) => (v === "" ? null : v)),
  hire_date: z.string().transform((v) => (v === "" ? null : v)),
};

export const medRegField = z
  .string()
  .trim()
  .refine((v) => MED_REG.test(v), "2 to 50 letters, digits, / or -.")
  .transform((v) => v.toUpperCase());

export const doctorTextShape = {
  qualifications: optionalText(500),
  bio: optionalText(2000),
};

export const ADMIN_DEPT_HINT =
  "The administrative department is where this person belongs on the organisation chart. It doesn't decide where a doctor sees patients.";

export const PRACTICE_DEPT_HINT =
  "Practice departments are where this doctor sees patients. Schedule blocks and bookings can only be in these departments.";

/** A list of checkboxes for picking a set (specializations, practice departments). */
export function CheckList({
  legend,
  hint,
  items,
  value,
  onChange,
  empty,
  error,
  disabled,
}: {
  legend: string;
  hint?: ReactNode;
  items: { id: string; label: string; note?: string; disabled?: boolean }[];
  value: string[];
  onChange: (next: string[]) => void;
  empty?: string;
  error?: string;
  disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled}>
      <Box
        component="legend"
        sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500, color: "text.primary" }}
      >
        {legend}
      </Box>
      {hint && (
        <Box component="p" sx={{ mt: 0.25, fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
          {hint}
        </Box>
      )}
      {items.length === 0 ? (
        <Box component="p" sx={{ mt: 1, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
          {empty ?? "Nothing to choose from."}
        </Box>
      ) : (
        <Box sx={{ mt: 1, display: "grid", gap: 1, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
          {items.map((it) => (
            <Checkbox
              key={it.id}
              label={it.label}
              hint={it.note}
              checked={value.includes(it.id)}
              disabled={it.disabled}
              onChange={(e) => onChange(e.target.checked ? [...value, it.id] : value.filter((x) => x !== it.id))}
            />
          ))}
        </Box>
      )}
      {error && (
        <Box
          component="p"
          sx={{ mt: 0.5, fontSize: "0.875rem", lineHeight: "1.3rem", color: "error.main" }}
          role="alert"
        >
          {error}
        </Box>
      )}
    </fieldset>
  );
}

export function MedRegHint() {
  return <>Letters, digits, / or -. Saved in capitals; must be unique.</>;
}
