"use client";

import { useState } from "react";
import { toast } from "sonner";
import { api, isApiError, type ApiError } from "@/api/client";
import type { Admission, Medicine, MedicationDose, MedicationOrder, Route, SafetyWarning, WardDoseStatus } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  Checkbox,
  DateTimeText,
  Dialog,
  Field,
  FormError,
  Input,
  Notice,
  PatientIdentity,
  SafetyOverride,
  Select,
  Textarea,
  fieldAria,
  overrideReasonProblem,
  safetyWarningsOf,
} from "@/components/ui";
import { AllergyBanner } from "@/features/clinical/AllergyBanner";
import { MedicinePicker } from "@/features/clinical/MedicinePicker";
import { routeForForm } from "@/features/clinical/prescriptionForm";
import { options, routeLabel, wardDoseStatusLabel } from "@/lib/labels";
import { medicineLabel } from "@/lib/medicine";
import { EarlierField, useEarlier } from "./EarlierField";
import Box from "@mui/material/Box";

const stack = { "& > :not(:last-child)": { mb: 2 } };

/** The latest dose really given (withdrawn, held and refused ones don't count). */
export function lastGiven(o: MedicationOrder): MedicationDose | null {
  return o.doses.filter((d) => d.status === "given" && !d.withdrawal).at(-1) ?? null;
}

const fieldErrors = (error: unknown): Record<string, string> =>
  isApiError(error)
    ? Object.fromEntries((error as ApiError).fields.filter((f) => f.loc.length === 2).map((f) => [String(f.loc[1]), f.msg]))
    : {};

/**
 * A doctor orders one medicine for the ward (guide 3.15). An allergy or the same drug
 * already running comes back as warnings and saves nothing: ordering anyway needs a
 * reason, kept with the order.
 */
export function OrderMedicineDialog({
  admission,
  onClose,
  onSaved,
  onLost,
}: {
  admission: Admission;
  onClose: () => void;
  onSaved: () => void;
  onLost: () => void;
}) {
  const { can } = useAuth();
  const [medicine, setMedicine] = useState<Medicine | null>(null);
  const [dose, setDose] = useState("");
  const [route, setRoute] = useState<Route | "">("");
  const [frequency, setFrequency] = useState("");
  const [asNeeded, setAsNeeded] = useState(false);
  const [instructions, setInstructions] = useState("");
  const [warned, setWarned] = useState<{ warnings: SafetyWarning[]; medicine: string } | null>(null);
  const [override, setOverride] = useState("");
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // The warnings are about the medicine they were found for: change it and they go.
  const warnings = warned && warned.medicine === medicine?.id ? warned.warnings : null;

  const problems: Record<string, string | undefined> = {
    medicine_id: medicine ? undefined : "Choose a medicine.",
    dose: dose.trim() ? undefined : "Say how much, like 1 g or 1 tablet.",
    route: route ? undefined : "Choose a route.",
    frequency: frequency.trim() ? undefined : "Say how often, like every 8 hours.",
  };
  const server = fieldErrors(error);
  const shown = (k: string) => (touched ? problems[k] : undefined) ?? server[k];

  const save = async () => {
    setTouched(true);
    if (Object.values(problems).some(Boolean)) return;
    if (warnings) {
      const problem = overrideReasonProblem(override);
      setOverrideError(problem);
      if (problem) {
        document.getElementById("ward-override")?.focus();
        return;
      }
    }
    setBusy(true);
    setError(null);
    try {
      await api.post<MedicationOrder>(`/admissions/${admission.id}/medications`, {
        medicine_id: medicine!.id,
        dose: dose.trim(),
        route,
        frequency: frequency.trim(),
        as_needed: asNeeded,
        ...(instructions.trim() ? { instructions: instructions.trim() } : {}),
        // Only counts if the server still finds warnings.
        ...(warnings ? { override_reason: override.trim() } : {}),
      });
      onSaved();
      toast.success(`${medicine!.name} ordered`);
      onClose();
    } catch (err) {
      setBusy(false);
      const found = safetyWarningsOf(err);
      if (found) {
        setWarned({ warnings: found, medicine: medicine!.id });
        setTimeout(() => document.getElementById("ward-override")?.focus(), 0);
      } else if (isApiError(err) && err.networkError) {
        // Ordering twice would run the medicine twice (guide 9.3): let them look first.
        onLost();
        onClose();
      } else setError(err);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      dismissable={!busy}
      confirmDiscard={!!medicine || !!dose}
      size="lg"
      title="Order a medicine"
      description={<PatientIdentity size="sm" patient={admission.patient} />}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Go back
          </Button>
          <Button variant={warnings ? "danger" : "primary"} onClick={() => void save()} loading={busy}>
            {warnings ? "Order anyway" : "Order medicine"}
          </Button>
        </>
      }
    >
      <Box sx={stack}>
        {can("medical_history:read") && <AllergyBanner patientId={admission.patient.id} sx={{}} />}
        <FormError error={error} />
        {warnings && (
          <SafetyOverride
            id="ward-override"
            warnings={warnings}
            reason={override}
            onReasonChange={(r) => {
              setOverride(r);
              if (overrideError) setOverrideError(overrideReasonProblem(r));
            }}
            error={overrideError}
            verb="order"
          />
        )}
        <MedicinePicker
          id="ward-medicine"
          n={1}
          chosen={medicine ? { label: medicineLabel(medicine), generic: medicine.generic_name } : null}
          error={shown("medicine_id")}
          onChoose={(m) => {
            setMedicine(m);
            setRoute(routeForForm(m.form));
            setTimeout(() => document.getElementById("ward-dose")?.focus(), 0);
          }}
          onClear={() => setMedicine(null)}
          onBlur={() => {}}
          fieldRef={() => {}}
        />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(3, minmax(0, 1fr))" } }}>
          <Field label="Dose" htmlFor="ward-dose" required error={shown("dose")} hint="Like 1 g or 1 tablet">
            <Input {...fieldAria("ward-dose", shown("dose"), true)} value={dose} maxLength={50} onChange={(e) => setDose(e.target.value)} autoComplete="off" />
          </Field>
          <Field label="Route" htmlFor="ward-route" required error={shown("route")}>
            <Select {...fieldAria("ward-route", shown("route"))} value={route} onChange={(e) => setRoute(e.target.value as Route)}>
              <option value="" disabled>
                Choose a route
              </option>
              {options(routeLabel).map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Frequency" htmlFor="ward-frequency" required error={shown("frequency")} hint="Like every 8 hours">
            <Input {...fieldAria("ward-frequency", shown("frequency"), true)} value={frequency} maxLength={50} onChange={(e) => setFrequency(e.target.value)} autoComplete="off" />
          </Field>
        </Box>
        <Checkbox checked={asNeeded} onChange={(e) => setAsNeeded(e.target.checked)} label="Only when needed" />
        <Field label="Instructions" htmlFor="ward-instructions" optional error={server.instructions} hint={asNeeded ? "Say when it's needed, like: for pain." : "Like: over 30 minutes."}>
          <Input {...fieldAria("ward-instructions", server.instructions, true)} value={instructions} maxLength={300} onChange={(e) => setInstructions(e.target.value)} autoComplete="off" />
        </Field>
      </Box>
    </Dialog>
  );
}

/** A nurse charts one dose of a running order: given, held or refused (with why). */
export function ChartDoseDialog({
  admission,
  order,
  onClose,
  onSaved,
  onLost,
}: {
  admission: Admission;
  order: MedicationOrder;
  onClose: () => void;
  onSaved: () => void;
  onLost: () => void;
}) {
  const [status, setStatus] = useState<WardDoseStatus>("given");
  const [note, setNote] = useState("");
  const when = useEarlier(order.ordered_at, "It wasn't ordered yet.");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const last = lastGiven(order);
  const text = note.trim();
  const server = fieldErrors(error);
  const noteProblem =
    status !== "given" && !text ? `Say why it was ${status}.` : text.length > 300 ? "At most 300 characters." : undefined;
  const noteError = (touched ? noteProblem : undefined) ?? server.note;

  const save = async () => {
    setTouched(true);
    if (noteProblem || when.problem) return;
    setBusy(true);
    setError(null);
    try {
      await api.post<MedicationDose>(`/admissions/${admission.id}/medications/${order.id}/doses`, {
        status,
        ...(when.at ? { at: when.at } : {}),
        ...(text ? { note: text } : {}),
      });
      onSaved();
      toast.success(`${order.medicine.name}: ${wardDoseStatusLabel[status].toLowerCase()}`);
      onClose();
    } catch (err) {
      setBusy(false);
      if (isApiError(err) && err.networkError) {
        onLost();
        onClose();
        return;
      }
      // Stopped meanwhile, or the patient left: the chart behind shows it.
      if (isApiError(err) && err.status === 400) onSaved();
      setError(err);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      dismissable={!busy}
      title="Chart a dose"
      description={<PatientIdentity size="sm" patient={admission.patient} />}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Go back
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={busy}>
            Chart dose
          </Button>
        </>
      }
    >
      <Box sx={stack}>
        <Notice tone="info" title={medicineLabel(order.medicine)}>
          {order.dose}, {routeLabel[order.route].toLowerCase()}, {order.frequency}
          {order.as_needed && " (as needed)"}
          {order.instructions && <Box>{order.instructions}</Box>}
          <Box sx={{ mt: 0.5 }}>
            {last ? (
              <>
                Last given{" "}
            <Box component="span" sx={{ fontWeight: 600 }}>
              <DateTimeText iso={last.at} />
            </Box>
              </>
            ) : (
              "No dose given yet"
            )}
          </Box>
        </Notice>
        <FormError error={error} />
        <Field label="What happened" htmlFor="dose-status" required error={server.status} sx={{ maxWidth: 240 }}>
          <Select {...fieldAria("dose-status", server.status)} value={status} onChange={(e) => setStatus(e.target.value as WardDoseStatus)}>
            {options(wardDoseStatusLabel).map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={status === "given" ? "Note" : "Why"} htmlFor="dose-note" required={status !== "given"} optional={status === "given"} error={noteError}>
          <Textarea {...fieldAria("dose-note", noteError)} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <EarlierField id="dose" label="It was earlier, not just now" value={when.fields} error={(touched ? when.problem : undefined) ?? server.at} />
      </Box>
    </Dialog>
  );
}
