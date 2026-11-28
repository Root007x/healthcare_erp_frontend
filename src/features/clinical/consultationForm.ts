import { z } from "zod";
import { isApiError } from "@/api/client";
import type { ConsultationContent, DiagnosisKind } from "@/api/types";
import { ICD10 } from "@/lib/forms";

/** The consultation editor's form model, rules (guide 3.5, 8) and comparisons. */

export interface DxForm {
  kind: DiagnosisKind;
  description: string;
  icd10_code: string;
}

export interface FormValues {
  chief_complaint: string;
  symptoms: string;
  examination: string;
  assessment_plan: string;
  diagnoses: DxForm[];
  follow_up_date: string;
  follow_up_instructions: string;
}

export type ContentField = keyof ConsultationContent;

export const CONTENT_FIELDS: ContentField[] = [
  "chief_complaint",
  "symptoms",
  "examination",
  "diagnoses",
  "assessment_plan",
  "follow_up_date",
  "follow_up_instructions",
];
export const FORM_FIELDS = CONTENT_FIELDS as readonly string[];

export const FIELD_LABEL: Record<ContentField, string> = {
  chief_complaint: "Chief complaint",
  symptoms: "Symptoms",
  examination: "Examination",
  diagnoses: "Diagnoses",
  assessment_plan: "Assessment and plan",
  follow_up_date: "Follow-up date",
  follow_up_instructions: "Follow-up instructions",
};

export const MAX_DIAGNOSES = 20;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters.`)
    .transform((v) => (v === "" ? null : v));

export function makeSchema(visitDay: string | null) {
  return z.object({
    chief_complaint: z
      .string()
      .trim()
      .min(2, "Enter the chief complaint (at least 2 characters).")
      .max(500, "Keep it under 500 characters."),
    symptoms: optionalText(4000),
    examination: optionalText(4000),
    assessment_plan: optionalText(4000),
    diagnoses: z
      .array(
        z.object({
          kind: z.enum(["primary", "secondary", "provisional"]),
          description: z
            .string()
            .trim()
            .min(2, "Describe the diagnosis (at least 2 characters).")
            .max(300, "Keep it under 300 characters."),
          icd10_code: z
            .string()
            .trim()
            .transform((v) => v.toUpperCase())
            .refine((v) => v === "" || ICD10.test(v), "Use an ICD-10 code such as J45.909 (U codes aren't accepted).")
            .transform((v) => (v === "" ? null : v)),
        }),
      )
      .max(MAX_DIAGNOSES, `Record up to ${MAX_DIAGNOSES} diagnoses.`)
      .refine((ds) => ds.filter((d) => d.kind === "primary").length <= 1, "Only one diagnosis can be primary."),
    follow_up_date: z
      .string()
      .refine((v) => v === "" || !visitDay || v > visitDay, "The follow-up date must be after the visit.")
      .transform((v) => (v === "" ? null : v)),
    follow_up_instructions: optionalText(1000),
  });
}

const blank = (s: string | null | undefined) => {
  const t = (s ?? "").trim();
  return t === "" ? null : t;
};

/** Either the form's values or a stored version: everything optional, "" or null for empty. */
type ContentLike = {
  [K in Exclude<ContentField, "diagnoses">]?: string | null;
} & {
  diagnoses?: { kind: DiagnosisKind; description?: string | null; icd10_code?: string | null }[] | null;
};

/** Content as the server would store it, for comparisons (no validation). */
export function toContent(v: ContentLike): ConsultationContent {
  return {
    chief_complaint: (v.chief_complaint ?? "").trim(),
    symptoms: blank(v.symptoms),
    examination: blank(v.examination),
    assessment_plan: blank(v.assessment_plan),
    diagnoses: (v.diagnoses ?? []).map((d) => ({
      kind: d.kind,
      description: (d.description ?? "").trim(),
      icd10_code: blank(d.icd10_code)?.toUpperCase() ?? null,
    })),
    follow_up_date: v.follow_up_date || null,
    follow_up_instructions: blank(v.follow_up_instructions),
  };
}

export const EMPTY: ConsultationContent = {
  chief_complaint: "",
  symptoms: null,
  examination: null,
  assessment_plan: null,
  diagnoses: [],
  follow_up_date: null,
  follow_up_instructions: null,
};

export const sameField = (a: ConsultationContent, b: ConsultationContent, f: ContentField) =>
  JSON.stringify(a[f] ?? null) === JSON.stringify(b[f] ?? null);
export const sameContent = (a: ConsultationContent, b: ConsultationContent) =>
  CONTENT_FIELDS.every((f) => sameField(a, b, f));

export const toDxForm = (c: ConsultationContent): DxForm[] =>
  (c.diagnoses ?? []).map((d) => ({ kind: d.kind, description: d.description, icd10_code: d.icd10_code ?? "" }));

export function toForm(c: ConsultationContent | null): FormValues {
  return {
    chief_complaint: c?.chief_complaint ?? "",
    symptoms: c?.symptoms ?? "",
    examination: c?.examination ?? "",
    assessment_plan: c?.assessment_plan ?? "",
    diagnoses: c ? toDxForm(c) : [],
    follow_up_date: c?.follow_up_date ?? "",
    follow_up_instructions: c?.follow_up_instructions ?? "",
  };
}

export const isNothingToChange = (e: unknown) =>
  isApiError(e) && e.status === 400 && /^Nothing to change/i.test(e.detail);
