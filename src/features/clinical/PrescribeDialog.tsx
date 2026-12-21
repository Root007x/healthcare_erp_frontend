"use client";

import { useRef, useState } from "react";
import { Controller, useFieldArray, useForm, useWatch, type UseFormReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { isApiError } from "@/api/client";
import type { Prescription, SafetyWarning } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  Dialog,
  Field,
  FormError,
  IconButton,
  Input,
  PatientIdentity,
  SafetyOverride,
  Select,
  Textarea,
  fieldAria,
  overrideReasonProblem,
  safetyWarningsOf,
  type PatientIdentityFields,
} from "@/components/ui";
import { applyServerErrors, preventEnterSubmit } from "@/lib/forms";
import { options, routeLabel } from "@/lib/labels";
import { medicineLabel } from "@/lib/medicine";
import { AllergyBanner } from "./AllergyBanner";
import { clinicalKeys, fetchConsultationPrescriptions, invalidatePrescriptions, issuePrescription } from "./api";
import { MedicinePicker } from "./MedicinePicker";
import { SaveAsTemplate, UseTemplate } from "./TemplateTools";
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
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";
import DeleteOutlineRounded from "@mui/icons-material/DeleteOutlineRounded";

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
  // Guide 3.8: a 409 with `warnings` (an allergy, or the same drug twice) saved nothing.
  // The doctor changes the medicines, or gives a reason and issues again.
  const [warned, setWarned] = useState<{ warnings: SafetyWarning[]; medicines: string } | null>(null);
  const [override, setOverride] = useState("");
  const [overrideError, setOverrideError] = useState<string | null>(null);
  // By id, not a ref: onSubmit is handed to handleSubmit during render.
  const focusOverride = () => setTimeout(() => document.getElementById("rx-override")?.focus(), 0);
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
  // The warnings are about the medicines they were found for: change those and they go.
  const medicines = (useWatch({ control, name: "items" }) ?? []).map((it) => it?.medicine_id ?? "").join(",");
  const warnings = warned && warned.medicines === medicines ? warned.warnings : null;

  const onSubmit = async (v: PrescribeOutput) => {
    setTopError(null);
    if (warnings) {
      const problem = overrideReasonProblem(override);
      setOverrideError(problem);
      if (problem) {
        focusOverride();
        return;
      }
    }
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
        // Only counts if the server still finds warnings; ignored otherwise.
        ...(warnings ? { override_reason: override.trim() } : {}),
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
      const found = safetyWarningsOf(err);
      if (found) {
        setWarned({ warnings: found, medicines: v.items.map((it) => it.medicine_id).join(",") });
        focusOverride();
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
          <Button
            variant={warnings ? "danger" : "primary"}
            type="submit"
            form="prescribe-form"
            loading={isSubmitting}
          >
            {warnings ? "Issue anyway" : "Issue prescription"}
          </Button>
        </>
      }
    >
      <Box
        component="form"
        id="prescribe-form"
        onSubmit={handleSubmit(onSubmit)}
        onKeyDown={preventEnterSubmit}
        noValidate
        sx={{ "& > :not(:last-child)": { mb: 2 } }}
      >
        <AllergyBanner patientId={patient.id} sx={{}} />
        <FormError message={topError} />
        <UseTemplate
          onApply={(list, notes) => {
            items.replace(list);
            form.setValue("notes", notes, { shouldDirty: true });
          }}
        />
        {warnings && (
          <SafetyOverride
            warnings={warnings}
            reason={override}
            onReasonChange={(r) => {
              setOverride(r);
              if (overrideError) setOverrideError(overrideReasonProblem(r));
            }}
            error={overrideError}
            verb="prescribe"
            id="rx-override"
          />
        )}
        {itemsError && (
          <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "error.main" }} role="alert">
            {itemsError}
          </Box>
        )}
        <Box component="ol" sx={{ "& > :not(:last-child)": { mb: 1.5 } }}>
          {items.fields.map((f, i) => (
            <li key={f.id}>
              <PrescribeItem form={form} index={i} canRemove={items.fields.length > 1} onRemove={() => remove(i)} />
            </li>
          ))}
        </Box>
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, justifyContent: "space-between" }}>
          <Button
            ref={addRef}
            size="sm"
            icon={<AddRounded sx={{ fontSize: 16 }} aria-hidden />}
            onClick={() =>
              items.append(emptyItem(), { shouldFocus: true, focusName: `items.${items.fields.length}.medicine_id` })
            }
            disabledReason={items.fields.length >= MAX_ITEMS ? `Up to ${MAX_ITEMS} medicines.` : null}
          >
            Add another medicine
          </Button>
          <SaveAsTemplate form={form} />
        </Box>
        <Field label="Notes" htmlFor="rx-notes" error={errors.notes?.message} optional>
          <Textarea
            {...fieldAria("rx-notes", errors.notes?.message)}
            {...register("notes")}
            rows={2}
            maxLength={1000}
          />
        </Field>
      </Box>
    </Dialog>
  );
}

/* ------------------------------------------------------------- one medicine */

export function PrescribeItem({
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
  const sr = (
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
      for medicine {n}
    </Box>
  );
  const titleId = `rx-${i}-title`;
  const chosenLabel = useWatch({ control, name: `items.${i}.medicine_label` });
  const chosenGeneric = useWatch({ control, name: `items.${i}.medicine_generic` });

  return (
    <Box role="group" aria-labelledby={titleId} sx={{ borderRadius: "4px", border: 1, borderColor: "divider", p: 1.5 }}>
      <Box sx={{ mb: 1, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
        <Box
          component="h3"
          id={titleId}
          tabIndex={-1}
          sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500, "&:focus": { outline: "none" } }}
        >
          Medicine {n}
        </Box>
        <IconButton
          label={`Remove medicine ${n}`}
          onClick={onRemove}
          disabled={!canRemove}
          sx={{ my: -0.5, "&:hover": { color: "error.main" }, "&:disabled": { opacity: 0.4 } }}
        >
          <DeleteOutlineRounded sx={{ fontSize: 16 }} aria-hidden />
        </IconButton>
      </Box>
      <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { sm: "repeat(6, minmax(0, 1fr))" } }}>
        <Box sx={{ gridColumn: { sm: "span 6 / span 6" } }}>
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
        </Box>
        <Field
          label={<>Dose{sr}</>}
          htmlFor={`rx-${i}-dose`}
          error={ie?.dose?.message}
          hint="Like 1 tablet or 5 ml"
          required
          sx={{ gridColumn: { sm: "span 2 / span 2" } }}
        >
          <Input
            {...fieldAria(`rx-${i}-dose`, ie?.dose?.message, true)}
            {...register(`items.${i}.dose`)}
            maxLength={50}
            autoComplete="off"
          />
        </Field>
        <Field
          label={<>Route{sr}</>}
          htmlFor={`rx-${i}-route`}
          error={ie?.route?.message}
          required
          sx={{ gridColumn: { sm: "span 2 / span 2" } }}
        >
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
          sx={{ gridColumn: { sm: "span 2 / span 2" } }}
        >
          <Input
            {...fieldAria(`rx-${i}-frequency`, ie?.frequency?.message, true)}
            {...register(`items.${i}.frequency`)}
            maxLength={50}
            autoComplete="off"
            sx={{ fontVariantNumeric: "tabular-nums" }}
          />
        </Field>
        <Field
          label={<>Days{sr}</>}
          htmlFor={`rx-${i}-duration`}
          error={ie?.duration_days?.message}
          hint="Empty means until reviewed"
          sx={{ gridColumn: { sm: "span 2 / span 2" } }}
        >
          <Input
            {...fieldAria(`rx-${i}-duration`, ie?.duration_days?.message, true)}
            {...register(`items.${i}.duration_days`)}
            inputMode="numeric"
            autoComplete="off"
            sx={{ fontVariantNumeric: "tabular-nums" }}
          />
        </Field>
        <QuantityField form={form} index={i} />
        <Field
          label={<>Instructions{sr}</>}
          htmlFor={`rx-${i}-instructions`}
          error={ie?.instructions?.message}
          hint="Like After meals"
          optional
          sx={{ gridColumn: { sm: "span 6 / span 6" } }}
        >
          <Input
            {...fieldAria(`rx-${i}-instructions`, ie?.instructions?.message, true)}
            {...register(`items.${i}.instructions`)}
            maxLength={300}
            autoComplete="off"
          />
        </Field>
      </Box>
    </Box>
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
          Quantity (units)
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
            for medicine {i + 1}
          </Box>
        </>
      }
      htmlFor={id}
      error={error}
      required
      hint="1 to 10,000"
      sx={{ gridColumn: { sm: "span 2 / span 2" } }}
    >
      <Input
        {...fieldAria(id, error, true)}
        {...register(`items.${i}.quantity`)}
        inputMode="numeric"
        autoComplete="off"
        sx={{ fontVariantNumeric: "tabular-nums" }}
      />
      {suggested !== null && String(suggested) !== item.quantity?.trim() && (
        <Box
          component="p"
          sx={{
            mt: 0.5,
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            columnGap: 1,
            fontSize: "0.78rem",
            lineHeight: "1.1rem",
            color: "text.secondary",
          }}
        >
          <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
            Suggested: {suggested}
          </Box>
          <Button
            size="sm"
            variant="ghost"
            sx={{ my: -0.5, height: "28px", px: 1 }}
            onClick={() =>
              setValue(`items.${i}.quantity`, String(suggested), { shouldDirty: true, shouldValidate: true })
            }
          >
            Use {suggested}
          </Button>
        </Box>
      )}
    </Field>
  );
}
