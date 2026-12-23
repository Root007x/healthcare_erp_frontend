"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, isApiError, openPdf, type ApiError } from "@/api/client";
import { useAllStaff } from "@/api/lookups";
import type { BirthOutcome, BirthRecord, DeliveryMethod, Sex } from "@/api/types";
import { StayField, useStayChoice, type StayChoice } from "@/components/inpatient";
import { Button, DateInput, Dialog, Field, FormError, Input, Select, Textarea } from "@/components/ui";
import { birthOutcomeLabel, deliveryMethodLabel, options, sexLabel } from "@/lib/labels";
import { hospitalInstant, hospitalTimeOf, hospitalToday } from "@/lib/time";
import { invalidateVitalRecords } from "./api";
import Box from "@mui/material/Box";
import { toast } from "sonner";

interface Form {
  day: string;
  time: string;
  outcome: BirthOutcome | "";
  sex: Sex | "";
  weight: string;
  method: DeliveryMethod | "";
  gestation: string;
  order: string;
  babyName: string;
  fatherName: string;
  attendedBy: string;
  notes: string;
  stay: StayChoice;
}

const initial = (): Form => ({
  day: hospitalToday(),
  time: hospitalTimeOf(),
  outcome: "",
  sex: "",
  weight: "",
  method: "",
  gestation: "",
  order: "1",
  babyName: "",
  fatherName: "",
  attendedBy: "",
  notes: "",
  stay: undefined,
});

const int = (s: string, min: number, max: number) => /^\d+$/.test(s) && Number(s) >= min && Number(s) <= max;

/**
 * Records one baby born to this patient, the mother (guide 3.2). Twins are two records,
 * birth order 1 and 2. Saving the same baby twice is refused with a 409 naming the
 * existing number, shown as it comes. A lost connection may have saved it: the list
 * reloads and the person checks it (guide 9.3). The baby isn't a patient until
 * registered.
 */
export function RecordBirthDialog({
  open,
  onOpenChange,
  patientId,
  motherName,
  onLost,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  patientId: string;
  motherName: string;
  onLost: () => void;
}) {
  const qc = useQueryClient();
  const staff = useAllStaff(false, open);
  const [form, setForm] = useState(initial);
  const [wasOpen, setWasOpen] = useState(open);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setForm(initial());
      setTouched(false);
      setError(null);
    }
  }
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  const stayId = useStayChoice(patientId, form.stay, open);

  const today = hospitalToday();
  const name = (s: string) => (s.trim() && (s.trim().length < 2 || s.trim().length > 100) ? "2 to 100 characters." : undefined);
  const problems: Record<string, string | undefined> = {
    born_at: !form.day || !form.time ? "Choose the day and time." : form.day > today || (form.day === today && form.time > hospitalTimeOf()) ? "Can't be in the future." : undefined,
    outcome: form.outcome ? undefined : "Choose the outcome.",
    sex: form.sex ? undefined : "Choose the sex.",
    weight_grams: int(form.weight, 300, 7000) ? undefined : "In grams, from 300 to 7000.",
    delivery_method: form.method ? undefined : "Choose how the baby was delivered.",
    gestation_weeks: form.gestation && !int(form.gestation, 20, 45) ? "From 20 to 45 weeks, or leave empty." : undefined,
    birth_order: int(form.order, 1, 9) ? undefined : "1 to 9 (2 for the second twin).",
    baby_name: name(form.babyName),
    father_name: name(form.fatherName),
    notes: form.notes.trim().length > 1000 ? "At most 1000 characters." : undefined,
  };
  const server: Record<string, string> = isApiError(error)
    ? Object.fromEntries((error as ApiError).fields.filter((f) => f.loc.length === 2).map((f) => [String(f.loc[1]), f.msg]))
    : {};
  const shown = (k: string) => (touched ? problems[k] : undefined) ?? server[k];

  const submit = async () => {
    setTouched(true);
    if (Object.values(problems).some(Boolean)) return;
    setBusy(true);
    setError(null);
    try {
      const b = await api.post<BirthRecord>(`/patients/${patientId}/births`, {
        born_at: hospitalInstant(form.day, form.time),
        outcome: form.outcome,
        sex: form.sex,
        weight_grams: Number(form.weight),
        delivery_method: form.method,
        birth_order: Number(form.order),
        ...(form.gestation ? { gestation_weeks: Number(form.gestation) } : {}),
        ...(form.babyName.trim() ? { baby_name: form.babyName.trim() } : {}),
        ...(form.fatherName.trim() ? { father_name: form.fatherName.trim() } : {}),
        ...(form.attendedBy ? { attended_by_id: form.attendedBy } : {}),
        ...(stayId ? { admission_id: stayId } : {}),
        ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
      });
      void invalidateVitalRecords(qc, patientId);
      toast.success(`Birth recorded as ${b.number}`, {
        description: b.outcome === "live_birth" ? "To give the baby care, register them as a patient." : undefined,
        action: { label: "Print", onClick: () => void openPdf(`/birth-records/${b.id}/pdf`, `${b.number}.pdf`).catch(() => toast.error("It didn't open. Print it from the list.")) },
        duration: 15_000,
      });
      setBusy(false);
      onOpenChange(false);
    } catch (err) {
      setBusy(false);
      if (isApiError(err) && err.networkError) {
        void invalidateVitalRecords(qc, patientId);
        onLost();
        onOpenChange(false);
      } else setError(err);
    }
  };

  const attendants = (staff.data ?? [])
    .filter((s) => s.is_active && (s.staff_type === "doctor" || s.staff_type === "nurse"))
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
  const pick = <T extends string>(id: string, label: string, value: T | "", labels: Record<T, string>, key: keyof Form) => (
    <Field label={label} htmlFor={id} required error={shown(key === "method" ? "delivery_method" : key)}>
      <Select id={id} value={value} onChange={(e) => set(key, e.target.value as never)}>
        <option value="">Choose…</option>
        {options(labels).map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </Field>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !busy && onOpenChange(o)}
      dismissable={!busy}
      confirmDiscard={touched || !!form.weight}
      size="lg"
      title="Record a birth"
      description={`${motherName} is the mother. A record can't be changed: a mistake is cancelled and recorded again.`}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Go back
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={busy}>
            Record birth
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "1fr 1fr 1fr" } }}>
          <Field label="Born on" htmlFor="birth-day" required error={shown("born_at")}>
            <DateInput id="birth-day" value={form.day} max={today} onChange={(e) => set("day", e.target.value)} />
          </Field>
          <Field label="At" htmlFor="birth-time" required>
            <Input id="birth-time" type="time" value={form.time} onChange={(e) => set("time", e.target.value)} />
          </Field>
          <Field label="Birth order" htmlFor="birth-order" required error={shown("birth_order")} hint="2 for the second twin.">
            <Input id="birth-order" inputMode="numeric" value={form.order} onChange={(e) => set("order", e.target.value)} />
          </Field>
        </Box>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "1fr 1fr" } }}>
          {pick("birth-outcome", "Outcome", form.outcome, birthOutcomeLabel, "outcome")}
          {pick("birth-sex", "Sex", form.sex, sexLabel, "sex")}
        </Box>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "1fr 1fr 1fr" } }}>
          <Field label="Weight (g)" htmlFor="birth-weight" required error={shown("weight_grams")}>
            <Input id="birth-weight" inputMode="numeric" value={form.weight} onChange={(e) => set("weight", e.target.value)} />
          </Field>
          {pick("birth-method", "Delivery", form.method, deliveryMethodLabel, "method")}
          <Field label="Gestation (weeks)" htmlFor="birth-gestation" optional error={shown("gestation_weeks")}>
            <Input id="birth-gestation" inputMode="numeric" value={form.gestation} onChange={(e) => set("gestation", e.target.value)} />
          </Field>
        </Box>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "1fr 1fr" } }}>
          <Field label="Baby's name" htmlFor="birth-baby" optional error={shown("baby_name")} hint="For the birth registration.">
            <Input id="birth-baby" value={form.babyName} onChange={(e) => set("babyName", e.target.value)} autoComplete="off" />
          </Field>
          <Field label="Father's name" htmlFor="birth-father" optional error={shown("father_name")}>
            <Input id="birth-father" value={form.fatherName} onChange={(e) => set("fatherName", e.target.value)} autoComplete="off" />
          </Field>
        </Box>
        <Field label="Attended by" htmlFor="birth-attended" optional>
          <Select id="birth-attended" value={form.attendedBy} onChange={(e) => set("attendedBy", e.target.value)}>
            <option value="">Not recorded</option>
            {attendants.map((s) => (
              <option key={s.id} value={s.id}>
                {s.full_name}
                {s.designation ? `, ${s.designation}` : ""}
              </option>
            ))}
          </Select>
        </Field>
        <StayField id="birth-stay" patientId={patientId} value={stayId} onChange={(id) => set("stay", id)} />
        <Field label="Notes" htmlFor="birth-notes" optional error={shown("notes")}>
          <Textarea id="birth-notes" rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} />
        </Field>
      </Box>
    </Dialog>
  );
}
