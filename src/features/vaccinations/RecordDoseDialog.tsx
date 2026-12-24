"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, isApiError, type ApiError } from "@/api/client";
import type { Immunization, VaccinationSite } from "@/api/types";
import { VisitField, useVisitChoice, type VisitChoice } from "@/components/VisitField";
import { Button, Checkbox, DateInput, Dialog, Field, FormError, Input, Select, Textarea } from "@/components/ui";
import { options, vaccinationSiteLabel } from "@/lib/labels";
import { hospitalToday } from "@/lib/time";
import { invalidateVaccinations, useVaccines } from "./api";
import Box from "@mui/material/Box";
import { toast } from "sonner";

export interface DosePreset {
  vaccineId: string;
  doseNumber: number;
}

/**
 * Records one dose (guide 3.2): vaccine and dose number pre-filled from the row the nurse
 * clicked. A dose given here names its batch, read off the vial; one copied from the
 * patient's card may not, and may be of a vaccine no longer given here. The server's
 * 409 (dose already recorded) and 400s show as they come. A lost connection may have
 * saved it, so the chart is reloaded instead of resending (guide 9.3).
 */
export function RecordDoseDialog({
  open,
  onOpenChange,
  patientId,
  patientName,
  preset,
  onLost,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  patientId: string;
  patientName: string;
  preset: DosePreset | null;
  onLost: () => void;
}) {
  const qc = useQueryClient();
  const vaccines = useVaccines(true, open);
  const [form, setForm] = useState(() => initial(preset));
  const [seenPreset, setSeenPreset] = useState(preset);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // A new row clicked: start from its vaccine and dose (state reset during render).
  if (preset !== seenPreset) {
    setSeenPreset(preset);
    setForm(initial(preset));
    setTouched(false);
    setError(null);
  }
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  const chosen = vaccines.data?.find((v) => v.id === form.vaccineId);
  const today = hospitalToday();
  // Today's visit is assumed only for a dose given here today.
  const todaysVisit = useVisitChoice(patientId, form.visit, open);
  const visitId = !form.givenHere ? "" : (form.visit ?? (form.givenOn === today ? todaysVisit : ""));
  const dose = Number(form.dose);
  const problems: Record<string, string | undefined> = {
    vaccine_id: !form.vaccineId
      ? "Choose the vaccine."
      : chosen && !chosen.is_active && form.givenHere
        ? "No longer given here: only a dose from the patient's card can be recorded."
        : undefined,
    dose_number: !/^\d+$/.test(form.dose) || dose < 1 || dose > 20 ? "A dose number from 1 to 20." : undefined,
    given_on: !form.givenOn ? "Choose the day." : form.givenOn > today ? "Can't be in the future." : undefined,
    batch_number: form.givenHere && !form.batch.trim() ? "Read the batch number off the vial." : form.batch.trim().length > 50 ? "At most 50 characters." : undefined,
    notes: form.notes.trim().length > 1000 ? "At most 1000 characters." : undefined,
  };
  const server: Record<string, string> = isApiError(error)
    ? Object.fromEntries((error as ApiError).fields.filter((f) => f.loc.length === 2).map((f) => [String(f.loc[1]), f.msg]))
    : {};
  const shown = (k: string) => (touched ? problems[k] : undefined) ?? server[k];

  const close = (o: boolean) => {
    if (busy) return;
    if (!o) {
      setForm(initial(preset));
      setTouched(false);
      setError(null);
    }
    onOpenChange(o);
  };

  const submit = async () => {
    setTouched(true);
    if (Object.values(problems).some(Boolean)) return;
    setBusy(true);
    setError(null);
    try {
      await api.post<Immunization>(`/patients/${patientId}/immunizations`, {
        vaccine_id: form.vaccineId,
        dose_number: dose,
        given_on: form.givenOn,
        given_here: form.givenHere,
        ...(form.batch.trim() ? { batch_number: form.batch.trim() } : {}),
        ...(form.site ? { site: form.site } : {}),
        ...(visitId ? { appointment_id: visitId } : {}),
        ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
      });
      void invalidateVaccinations(qc, patientId);
      toast.success(`${chosen?.name ?? "Dose"} dose ${dose} recorded`);
      setBusy(false);
      close(false);
    } catch (err) {
      setBusy(false);
      if (isApiError(err) && err.networkError) {
        void invalidateVaccinations(qc, patientId);
        onLost();
        close(false);
      } else setError(err);
    }
  };

  const listed = (vaccines.data ?? []).filter((v) => v.is_active || !form.givenHere || v.id === form.vaccineId);

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      dismissable={!busy}
      confirmDiscard={!!form.batch.trim() || !!form.notes.trim()}
      title="Record a vaccination"
      description={`For ${patientName}.`}
      footer={
        <>
          <Button variant="ghost" onClick={() => close(false)} disabled={busy}>
            Go back
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={busy}>
            Record dose
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} />
        <Checkbox
          checked={!form.givenHere}
          onChange={(e) => set("givenHere", !e.target.checked)}
          label="Copied from the patient's card (given elsewhere or earlier)"
        />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "2fr 1fr" } }}>
          <Field label="Vaccine" htmlFor="dose-vaccine" required error={shown("vaccine_id")}>
            <Select id="dose-vaccine" value={form.vaccineId} onChange={(e) => set("vaccineId", e.target.value)}>
              <option value="">Choose…</option>
              {listed.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                  {v.is_active ? "" : " (no longer given)"}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Dose number" htmlFor="dose-number" required error={shown("dose_number")}>
            <Input id="dose-number" inputMode="numeric" value={form.dose} onChange={(e) => set("dose", e.target.value)} />
          </Field>
        </Box>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "1fr 1fr" } }}>
          <Field label="Given on" htmlFor="dose-on" required error={shown("given_on")}>
            <DateInput id="dose-on" value={form.givenOn} max={today} onChange={(e) => set("givenOn", e.target.value)} />
          </Field>
          <Field
            label="Batch number"
            htmlFor="dose-batch"
            required={form.givenHere}
            optional={!form.givenHere}
            error={shown("batch_number")}
            hint={form.givenHere ? "From the vial." : undefined}
          >
            <Input id="dose-batch" autoComplete="off" value={form.batch} onChange={(e) => set("batch", e.target.value)} />
          </Field>
        </Box>
        <Field label="Site" htmlFor="dose-site" optional>
          <Select id="dose-site" value={form.site} onChange={(e) => set("site", e.target.value as VaccinationSite | "")}>
            <option value="">Not recorded</option>
            {options(vaccinationSiteLabel).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        {form.givenHere && (
          <VisitField id="dose-visit" patientId={patientId} value={visitId} onChange={(id) => set("visit", id)} />
        )}
        <Field label="Notes" htmlFor="dose-notes" optional error={shown("notes")}>
          <Textarea id="dose-notes" rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} />
        </Field>
      </Box>
    </Dialog>
  );
}

interface Form {
  vaccineId: string;
  dose: string;
  givenOn: string;
  givenHere: boolean;
  batch: string;
  site: VaccinationSite | "";
  notes: string;
  visit: VisitChoice;
}

function initial(preset: DosePreset | null): Form {
  return {
    vaccineId: preset?.vaccineId ?? "",
    dose: preset ? String(preset.doseNumber) : "1",
    givenOn: hospitalToday(),
    givenHere: true,
    batch: "",
    site: "",
    notes: "",
    visit: undefined,
  };
}
