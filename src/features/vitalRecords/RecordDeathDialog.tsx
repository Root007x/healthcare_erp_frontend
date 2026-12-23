"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, isApiError, openPdf, type ApiError } from "@/api/client";
import type { DeathManner, DeathPlace, DeathRecord } from "@/api/types";
import { StayField, useStayChoice, type StayChoice } from "@/components/inpatient";
import { Button, DateInput, Dialog, Field, FormError, Input, Notice, Select, Textarea } from "@/components/ui";
import { deathMannerLabel, deathPlaceLabel, options } from "@/lib/labels";
import { hospitalInstant, hospitalTimeOf, hospitalToday } from "@/lib/time";
import { invalidateVitalRecords } from "./api";
import Box from "@mui/material/Box";
import { toast } from "sonner";

interface Form {
  day: string;
  time: string;
  place: DeathPlace | "";
  immediate: string;
  due1: string;
  due2: string;
  due3: string;
  other: string;
  manner: DeathManner | "";
  stay: StayChoice;
}

const initial = (): Form => ({
  day: hospitalToday(),
  time: hospitalTimeOf(),
  place: "",
  immediate: "",
  due1: "",
  due2: "",
  due3: "",
  other: "",
  manner: "",
  stay: undefined,
});

/**
 * The medical certificate of cause of death (guide 3.2), by the doctor signed in. Part I
 * runs from the immediate cause down, each line "due to" the one above; Part II the
 * other conditions. Once saved the patient gets no new visits; the chart offers to
 * cancel the ones booked. A lost connection may have saved it: the chart reloads.
 */
export function RecordDeathDialog({
  open,
  onOpenChange,
  patientId,
  patientName,
  onLost,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  patientId: string;
  patientName: string;
  onLost: () => void;
}) {
  const qc = useQueryClient();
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
  const causeProblem = (s: string, required = false) =>
    !s.trim() ? (required ? "The disease or condition that led directly to death." : undefined) : s.trim().length < 2 || s.trim().length > 300 ? "2 to 300 characters." : undefined;
  const problems: Record<string, string | undefined> = {
    died_at: !form.day || !form.time ? "Choose the day and time." : form.day > today || (form.day === today && form.time > hospitalTimeOf()) ? "Can't be in the future." : undefined,
    place: form.place ? undefined : "Choose where.",
    immediate_cause: causeProblem(form.immediate, true),
    due_to_1: causeProblem(form.due1),
    due_to_2: form.due2.trim() && !form.due1.trim() ? "Fill in (b) first." : causeProblem(form.due2),
    due_to_3: form.due3.trim() && !form.due2.trim() ? "Fill in (c) first." : causeProblem(form.due3),
    other_conditions: form.other.trim() && (form.other.trim().length < 2 || form.other.trim().length > 500) ? "2 to 500 characters." : undefined,
    manner: form.manner ? undefined : "Choose the manner of death.",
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
    const opt = (k: string, v: string) => (v.trim() ? { [k]: v.trim() } : {});
    try {
      const d = await api.post<DeathRecord>(`/patients/${patientId}/deaths`, {
        died_at: hospitalInstant(form.day, form.time),
        place: form.place,
        immediate_cause: form.immediate.trim(),
        manner: form.manner,
        ...(stayId ? { admission_id: stayId } : {}),
        ...opt("due_to_1", form.due1),
        ...opt("due_to_2", form.due2),
        ...opt("due_to_3", form.due3),
        ...opt("other_conditions", form.other),
      });
      void invalidateVitalRecords(qc, patientId);
      toast.success(`Death recorded as ${d.number}`, {
        action: { label: "Print", onClick: () => void openPdf(`/death-records/${d.id}/pdf`, `${d.number}.pdf`).catch(() => toast.error("It didn't open. Print it from the list.")) },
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

  const causeField = (key: "due1" | "due2" | "due3", field: string, letter: string) => (
    <Field label={`(${letter}) Due to`} htmlFor={`death-${key}`} optional error={shown(field)}>
      <Input id={`death-${key}`} value={form[key]} onChange={(e) => set(key, e.target.value)} autoComplete="off" />
    </Field>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !busy && onOpenChange(o)}
      dismissable={!busy}
      confirmDiscard={!!form.immediate.trim()}
      size="lg"
      title="Certify a death"
      description={`${patientName}. You certify it as the doctor signed in.`}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Go back
          </Button>
          <Button variant="danger" onClick={() => void submit()} loading={busy}>
            Record death
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "1.5fr 1fr 2fr" } }}>
          <Field label="Died on" htmlFor="death-day" required error={shown("died_at")}>
            <DateInput id="death-day" value={form.day} max={today} onChange={(e) => set("day", e.target.value)} />
          </Field>
          <Field label="At" htmlFor="death-time" required>
            <Input id="death-time" type="time" value={form.time} onChange={(e) => set("time", e.target.value)} />
          </Field>
          <Field label="Where" htmlFor="death-place" required error={shown("place")}>
            <Select id="death-place" value={form.place} onChange={(e) => set("place", e.target.value as DeathPlace | "")}>
              <option value="">Choose…</option>
              {options(deathPlaceLabel).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
        </Box>
        <StayField id="death-stay" patientId={patientId} value={stayId} onChange={(id) => set("stay", id)} />
        <Box component="h3" sx={{ m: 0, typography: "subtitle2" }}>
          Part I: the chain of events leading to death
        </Box>
        <Field label="(a) Immediate cause" htmlFor="death-immediate" required error={shown("immediate_cause")}>
          <Input id="death-immediate" value={form.immediate} onChange={(e) => set("immediate", e.target.value)} autoComplete="off" />
        </Field>
        {causeField("due1", "due_to_1", "b")}
        {causeField("due2", "due_to_2", "c")}
        {causeField("due3", "due_to_3", "d")}
        <Box component="h3" sx={{ m: 0, typography: "subtitle2" }}>
          Part II
        </Box>
        <Field label="Other significant conditions" htmlFor="death-other" optional error={shown("other_conditions")} hint="Contributing to death but not part of the chain above.">
          <Textarea id="death-other" rows={2} value={form.other} onChange={(e) => set("other", e.target.value)} />
        </Field>
        <Field label="Manner of death" htmlFor="death-manner" required error={shown("manner")}>
          <Select id="death-manner" value={form.manner} onChange={(e) => set("manner", e.target.value as DeathManner | "")}>
            <option value="">Choose…</option>
            {options(deathMannerLabel).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        <Notice tone="caution">
          Once recorded, the patient can&apos;t be booked, take a walk-in place or check in, and gets no texts. A
          mistaken record is cancelled by a doctor.
        </Notice>
      </Box>
    </Dialog>
  );
}
