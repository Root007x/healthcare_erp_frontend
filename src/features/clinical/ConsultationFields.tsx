"use client";

import { useRef } from "react";
import type { useFieldArray, UseFormReturn } from "react-hook-form";
import { Plus, Trash2 } from "lucide-react";
import type { ConsultationContent } from "@/api/types";
import { Button, Field, IconButton, Input, Select, Textarea, fieldAria } from "@/components/ui";
import { diagnosisKindLabel, options } from "@/lib/labels";
import { addDays, formatDay } from "@/lib/time";
import { MAX_DIAGNOSES, type FormValues } from "./consultationForm";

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
        <Textarea {...fieldAria("cc-symptoms", e.symptoms?.message)} {...register("symptoms")} rows={4} maxLength={4000} />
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

      <div className="grid gap-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
        <Field
          label="Follow-up date"
          htmlFor="cc-follow_up_date"
          error={e.follow_up_date?.message}
          optional
          hint={visitDay ? `After ${formatDay(visitDay)}` : undefined}
        >
          <Input
            type="date"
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
      </div>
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
    <fieldset className="min-w-0">
      <legend className="text-sm font-semibold text-ink">Diagnoses</legend>
      <p className="mt-0.5 text-xs text-ink-3">At most one primary. Signing needs at least one; a provisional one will do.</p>
      {dxRootError && (
        <p className="mt-1 text-sm text-alert" role="alert">
          {dxRootError}
        </p>
      )}
      {dx.fields.length === 0 ? (
        <p className="mt-2 text-sm text-ink-3">No diagnosis yet.</p>
      ) : (
        <ol className="mt-2 space-y-2 @container">
          {dx.fields.map((f, i) => {
            const de = e.diagnoses?.[i];
            const n = i + 1;
            return (
              <li
                key={f.id}
                className="grid items-start gap-3 rounded-md border border-rule p-3 @sm:grid-cols-[9.5rem_8.5rem_auto] @3xl:grid-cols-[minmax(0,1fr)_9.5rem_8.5rem_auto]"
              >
                <Field
                  label={
                    <>
                      Description<span className="sr-only"> of diagnosis {n}</span>
                    </>
                  }
                  htmlFor={`dx-${i}-description`}
                  error={de?.description?.message}
                  required
                  className="@sm:col-span-full @3xl:col-span-1"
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
                      Kind<span className="sr-only"> of diagnosis {n}</span>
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
                      ICD-10<span className="sr-only"> code of diagnosis {n}</span>
                    </>
                  }
                  htmlFor={`dx-${i}-icd`}
                  error={de?.icd10_code?.message}
                  optional
                >
                  <Input
                    {...fieldAria(`dx-${i}-icd`, de?.icd10_code?.message)}
                    {...register(`diagnoses.${i}.icd10_code`)}
                    className="font-mono uppercase"
                    maxLength={8}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="J45.909"
                  />
                </Field>
                <IconButton
                  label={`Remove diagnosis ${n}`}
                  onClick={() => remove(i)}
                  className="justify-self-end hover:text-alert @sm:mt-6"
                >
                  <Trash2 className="size-4" aria-hidden />
                </IconButton>
              </li>
            );
          })}
        </ol>
      )}
      <Button
        ref={addRef}
        size="sm"
        className="mt-2"
        icon={<Plus className="size-4" aria-hidden />}
        onClick={addDiagnosis}
        disabledReason={dx.fields.length >= MAX_DIAGNOSES ? `Up to ${MAX_DIAGNOSES} diagnoses.` : null}
      >
        Add diagnosis
      </Button>
    </fieldset>
  );
}
