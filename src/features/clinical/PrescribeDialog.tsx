"use client";

import { useRef, useState } from "react";
import { Controller, useFieldArray, useForm, useWatch, type UseFormReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { isApiError } from "@/api/client";
import type { Prescription } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  Dialog,
  Field,
  FormError,
  IconButton,
  Input,
  PatientIdentity,
  Select,
  Textarea,
  fieldAria,
  type PatientIdentityFields,
} from "@/components/ui";
import { applyServerErrors, preventEnterSubmit } from "@/lib/forms";
import { options, routeLabel } from "@/lib/labels";
import { medicineLabel } from "@/lib/medicine";
import { AllergyBanner } from "./AllergyBanner";
import { clinicalKeys, fetchConsultationPrescriptions, invalidatePrescriptions, issuePrescription } from "./api";
import { MedicinePicker } from "./MedicinePicker";
import {
  MAX_ITEMS,
  PRESCRIBE_FIELDS,
  emptyItem,
  prescribeSchema,
  routeForForm,
  suggestedQuantity,
  type PrescribeInput,
  type PrescribeOutput,
} from "./prescriptionForm";

export type PrescribingPatient = PatientIdentityFields & { id: string };

/**
 * Issue a prescription (guide 3.8). The patient's identity and allergies stay in view
 * while doses are entered; the page behind (and its allergy banner) is under the overlay.
 */
export function PrescribeDialog({
  consultationId,
  patient,
  onClose,
}: {
  consultationId: string;
  patient: PrescribingPatient;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [topError, setTopError] = useState<string | null>(null);
  const form = useForm<PrescribeInput, unknown, PrescribeOutput>({
    resolver: zodResolver(prescribeSchema),
    defaultValues: { items: [emptyItem()], notes: "" },
  });
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = form;
  const items = useFieldArray({ control, name: "items" });
  const addRef = useRef<HTMLButtonElement>(null);

  const onSubmit = async (v: PrescribeOutput) => {
    setTopError(null);
    const known = new Set(
      (qc.getQueryData<Prescription[]>(clinicalKeys.consultationPrescriptions(consultationId)) ?? []).map((p) => p.id),
    );
    try {
      await issuePrescription(consultationId, {
        items: v.items.map((it) => ({
          medicine_id: it.medicine_id,
          dose: it.dose,
          route: it.route,
          frequency: it.frequency,
          duration_days: it.duration_days,
          quantity: it.quantity,
          instructions: it.instructions,
        })),
        notes: v.notes,
      });
      toast.success("Prescription issued");
      onClose();
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        // Issuing twice makes a duplicate (guide 9.3): check the list before offering a retry.
        const fresh = await qc
          .fetchQuery({
            queryKey: clinicalKeys.consultationPrescriptions(consultationId),
            queryFn: ({ signal }) => fetchConsultationPrescriptions(consultationId, signal),
            staleTime: 0,
          })
          .catch(() => null);
        const landed = fresh?.find((p) => !known.has(p.id) && p.issued_by.id === user?.id);
        if (landed) {
          toast.success("Prescription issued");
          onClose();
          return;
        }
        setTopError(
          fresh
            ? "Couldn't reach the server, and the prescription isn't in the list, so it wasn't issued. Try again."
            : "Couldn't confirm with the server whether the prescription was issued. Close this, reload the list and check before issuing it again.",
        );
        return;
      }
      setTopError(applyServerErrors(err, setError, PRESCRIBE_FIELDS));
    } finally {
      invalidatePrescriptions(qc, { consultationId, patientId: patient.id });
    }
  };

  const remove = (i: number) => {
    items.remove(i);
    // Focus the row that took its place (or the one before, when the last was removed).
    const next = Math.min(i, items.fields.length - 2);
    setTimeout(() => {
      const el = next >= 0 ? document.getElementById(`rx-${next}-title`) : addRef.current;
      el?.focus();
    }, 0);
  };

  const itemsError = errors.items?.root?.message ?? errors.items?.message;

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Prescribe for ${patient.full_name}`}
      description={<PatientIdentity patient={patient} size="sm" copy={false} />}
      size="xl"
      dismissable={!isSubmitting}
      confirmDiscard={isDirty}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Close without issuing
          </Button>
          <Button variant="primary" type="submit" form="prescribe-form" loading={isSubmitting}>
            Issue prescription
          </Button>
        </>
      }
    >
      <form
        id="prescribe-form"
        onSubmit={handleSubmit(onSubmit)}
        onKeyDown={preventEnterSubmit}
        noValidate
        className="space-y-4"
      >
        <AllergyBanner patientId={patient.id} className="" />
        <FormError message={topError} />
        {itemsError && (
          <p className="text-sm text-alert" role="alert">
            {itemsError}
          </p>
        )}
        <ol className="space-y-3">
          {items.fields.map((f, i) => (
            <li key={f.id}>
              <PrescribeItem
                form={form}
                index={i}
                canRemove={items.fields.length > 1}
                onRemove={() => remove(i)}
              />
            </li>
          ))}
        </ol>
        <Button
          ref={addRef}
          size="sm"
          icon={<Plus className="size-4" aria-hidden />}
          onClick={() =>
            items.append(emptyItem(), { shouldFocus: true, focusName: `items.${items.fields.length}.medicine_id` })
          }
          disabledReason={items.fields.length >= MAX_ITEMS ? `Up to ${MAX_ITEMS} medicines.` : null}
        >
          Add another medicine
        </Button>
        <Field label="Notes" htmlFor="rx-notes" error={errors.notes?.message} optional>
          <Textarea {...fieldAria("rx-notes", errors.notes?.message)} {...register("notes")} rows={2} maxLength={1000} />
        </Field>
      </form>
    </Dialog>
  );
}

/* ------------------------------------------------------------- one medicine */

function PrescribeItem({
  form,
  index: i,
  canRemove,
  onRemove,
}: {
  form: UseFormReturn<PrescribeInput, unknown, PrescribeOutput>;
  index: number;
  canRemove: boolean;
  onRemove: () => void;
}) {
  const {
    register,
    control,
    setValue,
    setFocus,
    formState: { errors },
  } = form;
  const ie = errors.items?.[i];
  const n = i + 1;
  const sr = <span className="sr-only"> for medicine {n}</span>;
  const titleId = `rx-${i}-title`;
  const chosenLabel = useWatch({ control, name: `items.${i}.medicine_label` });
  const chosenGeneric = useWatch({ control, name: `items.${i}.medicine_generic` });

  return (
    <div role="group" aria-labelledby={titleId} className="rounded-md border border-rule p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 id={titleId} tabIndex={-1} className="text-sm font-semibold focus:outline-none">
          Medicine {n}
        </h3>
        <IconButton
          label={`Remove medicine ${n}`}
          onClick={onRemove}
          disabled={!canRemove}
          className="-my-1 hover:text-alert disabled:opacity-40"
        >
          <Trash2 className="size-4" aria-hidden />
        </IconButton>
      </div>
      <div className="grid gap-3 sm:grid-cols-6">
        <div className="sm:col-span-6">
          <Controller
            control={control}
            name={`items.${i}.medicine_id`}
            render={({ field }) => (
              <MedicinePicker
                id={`rx-${i}-medicine`}
                n={n}
                chosen={field.value ? { label: chosenLabel, generic: chosenGeneric || null } : null}
                error={ie?.medicine_id?.message}
                onBlur={field.onBlur}
                fieldRef={field.ref}
                onChoose={(m) => {
                  setValue(`items.${i}.medicine_label`, medicineLabel(m));
                  setValue(`items.${i}.medicine_generic`, m.generic_name ?? "");
                  setValue(`items.${i}.medicine_form`, m.form ?? "");
                  setValue(`items.${i}.route`, routeForForm(m.form), { shouldDirty: true });
                  field.onChange(m.id);
                  setTimeout(() => setFocus(`items.${i}.dose`), 0);
                }}
                onClear={() => {
                  setValue(`items.${i}.medicine_label`, "");
                  setValue(`items.${i}.medicine_generic`, "");
                  setValue(`items.${i}.medicine_form`, "");
                  field.onChange("");
                }}
              />
            )}
          />
        </div>
        <Field
          label={<>Dose{sr}</>}
          htmlFor={`rx-${i}-dose`}
          error={ie?.dose?.message}
          hint="Like 1 tablet or 5 ml"
          required
          className="sm:col-span-2"
        >
          <Input
            {...fieldAria(`rx-${i}-dose`, ie?.dose?.message, true)}
            {...register(`items.${i}.dose`)}
            maxLength={50}
            autoComplete="off"
          />
        </Field>
        <Field label={<>Route{sr}</>} htmlFor={`rx-${i}-route`} error={ie?.route?.message} required className="sm:col-span-2">
          <Select {...fieldAria(`rx-${i}-route`, ie?.route?.message)} {...register(`items.${i}.route`)}>
            <option value="" disabled>
              Choose a route
            </option>
            {options(routeLabel).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={<>Frequency{sr}</>}
          htmlFor={`rx-${i}-frequency`}
          error={ie?.frequency?.message}
          hint="Like 1+0+1: morning, noon, night"
          required
          className="sm:col-span-2"
        >
          <Input
            {...fieldAria(`rx-${i}-frequency`, ie?.frequency?.message, true)}
            {...register(`items.${i}.frequency`)}
            maxLength={50}
            autoComplete="off"
            className="tabular"
          />
        </Field>
        <Field
          label={<>Days{sr}</>}
          htmlFor={`rx-${i}-duration`}
          error={ie?.duration_days?.message}
          hint="Empty means until reviewed"
          className="sm:col-span-2"
        >
          <Input
            {...fieldAria(`rx-${i}-duration`, ie?.duration_days?.message, true)}
            {...register(`items.${i}.duration_days`)}
            inputMode="numeric"
            autoComplete="off"
            className="tabular"
          />
        </Field>
        <QuantityField form={form} index={i} />
        <Field
          label={<>Instructions{sr}</>}
          htmlFor={`rx-${i}-instructions`}
          error={ie?.instructions?.message}
          hint="Like After meals"
          optional
          className="sm:col-span-6"
        >
          <Input
            {...fieldAria(`rx-${i}-instructions`, ie?.instructions?.message, true)}
            {...register(`items.${i}.instructions`)}
            maxLength={300}
            autoComplete="off"
          />
        </Field>
      </div>
    </div>
  );
}

function QuantityField({
  form,
  index: i,
}: {
  form: UseFormReturn<PrescribeInput, unknown, PrescribeOutput>;
  index: number;
}) {
  const {
    register,
    control,
    setValue,
    formState: { errors },
  } = form;
  const item = useWatch({ control, name: `items.${i}` });
  const error = errors.items?.[i]?.quantity?.message;
  const suggested = suggestedQuantity(item);
  const id = `rx-${i}-quantity`;
  return (
    <Field
      label={
        <>
          Quantity (units)<span className="sr-only"> for medicine {i + 1}</span>
        </>
      }
      htmlFor={id}
      error={error}
      required
      hint="1 to 10,000"
      className="sm:col-span-2"
    >
      <Input
        {...fieldAria(id, error, true)}
        {...register(`items.${i}.quantity`)}
        inputMode="numeric"
        autoComplete="off"
        className="tabular"
      />
      {suggested !== null && String(suggested) !== item.quantity?.trim() && (
        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-ink-2">
          <span className="tabular">Suggested: {suggested}</span>
          <Button
            size="sm"
            variant="ghost"
            className="-my-1 h-7 px-2"
            onClick={() => setValue(`items.${i}.quantity`, String(suggested), { shouldDirty: true, shouldValidate: true })}
          >
            Use {suggested}
          </Button>
        </p>
      )}
    </Field>
  );
}
