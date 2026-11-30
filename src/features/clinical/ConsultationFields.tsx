"use client";

import { useRef } from "react";
import type { useFieldArray, UseFormReturn } from "react-hook-form";
import type { ConsultationContent } from "@/api/types";
import { Button, DateInput, Field, IconButton, Input, Select, Textarea, fieldAria } from "@/components/ui";
import { diagnosisKindLabel, options } from "@/lib/labels";
import { addDays, formatDay } from "@/lib/time";
import { MAX_DIAGNOSES, type FormValues } from "./consultationForm";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";
import DeleteOutlineRounded from "@mui/icons-material/DeleteOutlineRounded";

export type ConsultationForm = UseFormReturn<FormValues, unknown, ConsultationContent>;
export type DiagnosesArray = ReturnType<typeof useFieldArray<FormValues, "diagnoses">>;

/** The consultation's content fields, in the order the doctor writes them. */
export function ContentFields({
  form,
  dx,
  visitDay,
  dxRootError,
}: {
  form: ConsultationForm;
  dx: DiagnosesArray;
  visitDay: string | null;
  dxRootError: string | undefined;
}) {
  const {
    register,
    formState: { errors: e },
  } = form;

  return (
    <>
      <Field
        label="Chief complaint"
        htmlFor="cc-chief_complaint"
        error={e.chief_complaint?.message}
        required
        hint="In the patient's words, 2 to 500 characters."
      >
        <Textarea
          {...fieldAria("cc-chief_complaint", e.chief_complaint?.message, true)}
          {...register("chief_complaint")}
          rows={2}
          maxLength={500}
        />
      </Field>

      <Field label="Symptoms" htmlFor="cc-symptoms" error={e.symptoms?.message} optional>
        <Textarea
          {...fieldAria("cc-symptoms", e.symptoms?.message)}
          {...register("symptoms")}
          rows={4}
          maxLength={4000}
        />
      </Field>

      <Field label="Examination" htmlFor="cc-examination" error={e.examination?.message} optional>
        <Textarea
          {...fieldAria("cc-examination", e.examination?.message)}
          {...register("examination")}
          rows={4}
          maxLength={4000}
        />
      </Field>

      <DiagnosisRows form={form} dx={dx} dxRootError={dxRootError} />

      <Field label="Assessment and plan" htmlFor="cc-assessment_plan" error={e.assessment_plan?.message} optional>
        <Textarea
          {...fieldAria("cc-assessment_plan", e.assessment_plan?.message)}
          {...register("assessment_plan")}
          rows={5}
          maxLength={4000}
        />
      </Field>

      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "12rem minmax(0,1fr)" } }}>
        <Field
          label="Follow-up date"
          htmlFor="cc-follow_up_date"
          error={e.follow_up_date?.message}
          optional
          hint={visitDay ? `After ${formatDay(visitDay)}` : undefined}
        >
          <DateInput
            min={visitDay ? addDays(visitDay, 1) : undefined}
            {...fieldAria("cc-follow_up_date", e.follow_up_date?.message, !!visitDay)}
            {...register("follow_up_date")}
          />
        </Field>
        <Field
          label="Follow-up instructions"
          htmlFor="cc-follow_up_instructions"
          error={e.follow_up_instructions?.message}
          optional
        >
          <Textarea
            {...fieldAria("cc-follow_up_instructions", e.follow_up_instructions?.message)}
            {...register("follow_up_instructions")}
            rows={2}
            maxLength={1000}
          />
        </Field>
      </Box>
    </>
  );
}

/**
 * One row per diagnosis. The row lays itself out by the width of the editor (a container
 * query), not the window: beside the context column at 1024px the editor is narrow, so
 * the description takes its own line and kind, ICD-10 and remove share the next.
 */
function DiagnosisRows({
  form,
  dx,
  dxRootError,
}: {
  form: ConsultationForm;
  dx: DiagnosesArray;
  dxRootError: string | undefined;
}) {
  const {
    register,
    setFocus,
    formState: { errors: e },
  } = form;
  const addRef = useRef<HTMLButtonElement>(null);

  const addDiagnosis = () => {
    const hasPrimary = form.getValues("diagnoses").some((d) => d.kind === "primary");
    const n = dx.fields.length;
    dx.append(
      { kind: hasPrimary ? "secondary" : "primary", description: "", icd10_code: "" },
      { shouldFocus: true, focusName: `diagnoses.${n}.description` },
    );
  };

  const remove = (i: number) => {
    const left = dx.fields.length - 1;
    dx.remove(i);
    // Focus the row that took its place, the one before it, or "Add diagnosis".
    setTimeout(() => {
      if (left === 0) addRef.current?.focus();
      else setFocus(`diagnoses.${Math.min(i, left - 1)}.description`);
    }, 0);
  };

  return (
    <Box component="fieldset" sx={{ minWidth: "0px" }}>
      <Box
        component="legend"
        sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500, color: "text.primary" }}
      >
        Diagnoses
      </Box>
      <Box component="p" sx={{ mt: 0.25, fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
        At most one primary. Signing needs at least one; a provisional one will do.
      </Box>
      {dxRootError && (
        <Box
          component="p"
          sx={{ mt: 0.5, fontSize: "0.875rem", lineHeight: "1.3rem", color: "error.main" }}
          role="alert"
        >
          {dxRootError}
        </Box>
      )}
      {dx.fields.length === 0 ? (
        <Box component="p" sx={{ mt: 1, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
          No diagnosis yet.
        </Box>
      ) : (
        <Box component="ol" sx={{ mt: 1, containerType: "inline-size", "& > :not(:last-child)": { mb: 1 } }}>
          {dx.fields.map((f, i) => {
            const de = e.diagnoses?.[i];
            const n = i + 1;
            return (
              <Box
                component="li"
                key={f.id}
                sx={{
                  display: "grid",
                  alignItems: "start",
                  gap: 1.5,
                  borderRadius: "12px",
                  border: 1,
                  borderColor: "divider",
                  p: 1.5,
                  // Container widths, not the window's: the form sits in a column.
                  "@container (min-width: 384px)": { gridTemplateColumns: "9.5rem 8.5rem auto" },
                  "@container (min-width: 768px)": { gridTemplateColumns: "minmax(0, 1fr) 9.5rem 8.5rem auto" },
                }}
              >
                <Field
                  label={
                    <>
                      Description
                      <Box
                        component="span"
                        sx={{
                          position: "absolute",
                          width: "1px",
                          height: "1px",
                          p: 0,
                          m: "-1px",
                          overflow: "hidden",
                          clip: "rect(0, 0, 0, 0)",
                          whiteSpace: "nowrap",
                          border: 0,
                        }}
                      >
                        {" "}
                        of diagnosis {n}
                      </Box>
                    </>
                  }
                  htmlFor={`dx-${i}-description`}
                  error={de?.description?.message}
                  required
                  sx={{
                    "@container (min-width: 384px)": { gridColumn: "1 / -1" },
                    "@container (min-width: 768px)": { gridColumn: "span 1 / span 1" },
                  }}
                >
                  <Input
                    {...fieldAria(`dx-${i}-description`, de?.description?.message)}
                    {...register(`diagnoses.${i}.description`)}
                    maxLength={300}
                    autoComplete="off"
                  />
                </Field>
                <Field
                  label={
                    <>
                      Kind
                      <Box
                        component="span"
                        sx={{
                          position: "absolute",
                          width: "1px",
                          height: "1px",
                          p: 0,
                          m: "-1px",
                          overflow: "hidden",
                          clip: "rect(0, 0, 0, 0)",
                          whiteSpace: "nowrap",
                          border: 0,
                        }}
                      >
                        {" "}
                        of diagnosis {n}
                      </Box>
                    </>
                  }
                  htmlFor={`dx-${i}-kind`}
                  error={de?.kind?.message}
                >
                  <Select {...fieldAria(`dx-${i}-kind`, de?.kind?.message)} {...register(`diagnoses.${i}.kind`)}>
                    {options(diagnosisKindLabel).map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field
                  label={
                    <>
                      ICD-10
                      <Box
                        component="span"
                        sx={{
                          position: "absolute",
                          width: "1px",
                          height: "1px",
                          p: 0,
                          m: "-1px",
                          overflow: "hidden",
                          clip: "rect(0, 0, 0, 0)",
                          whiteSpace: "nowrap",
                          border: 0,
                        }}
                      >
                        {" "}
                        code of diagnosis {n}
                      </Box>
                    </>
                  }
                  htmlFor={`dx-${i}-icd`}
                  error={de?.icd10_code?.message}
                  hint="Like J45.909"
                  optional
                >
                  <Input
                    {...fieldAria(`dx-${i}-icd`, de?.icd10_code?.message, true)}
                    {...register(`diagnoses.${i}.icd10_code`)}
                    sx={{ fontFamily: "'Roboto Mono', ui-monospace, SFMono-Regular, monospace", textTransform: "uppercase" }}
                    maxLength={8}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </Field>
                <IconButton
                  label={`Remove diagnosis ${n}`}
                  onClick={() => remove(i)}
                  sx={{
                    justifySelf: "end",
                    "&:hover": { color: "error.main" },
                    "@container (min-width: 384px)": { mt: 3 },
                  }}
                >
                  <DeleteOutlineRounded sx={{ fontSize: 16 }} aria-hidden />
                </IconButton>
              </Box>
            );
          })}
        </Box>
      )}
      <Button
        ref={addRef}
        size="sm"
        sx={{ mt: 1 }}
        icon={<AddRounded sx={{ fontSize: 16 }} aria-hidden />}
        onClick={addDiagnosis}
        disabledReason={dx.fields.length >= MAX_DIAGNOSES ? `Up to ${MAX_DIAGNOSES} diagnoses.` : null}
      >
        Add diagnosis
      </Button>
    </Box>
  );
}
