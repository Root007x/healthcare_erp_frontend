"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, isApiError, type ApiError } from "@/api/client";
import type { VitalMeasurements, VitalSigns } from "@/api/types";
import { Button, DateInput, Dialog, Field, FormError, Input } from "@/components/ui";
import { hospitalInstant, hospitalTimeOf, hospitalToday } from "@/lib/time";
import { parseVital, VITAL_FIELDS } from "@/lib/vitals";
import { invalidateVitals } from "./api";
import Box from "@mui/material/Box";
import { toast } from "sonner";

type Texts = Partial<Record<keyof VitalMeasurements, string>>;

/**
 * Records one set of vital signs (guide 3.2, `vitals:write`): only the ones taken, at
 * least one; blood pressure needs both numbers. A reading never changes: a wrong one is
 * withdrawn and taken again. A lost connection may have saved it, so it is never resent:
 * the list is reloaded and the person checks it (guide 9.3).
 */
export function RecordVitalsDialog({
  open,
  onOpenChange,
  patientId,
  patientName,
  appointmentId,
  onLost,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  patientId: string;
  patientName: string;
  appointmentId?: string | null;
  onLost: () => void;
}) {
  const qc = useQueryClient();
  const [texts, setTexts] = useState<Texts>({});
  const [day, setDay] = useState(() => hospitalToday());
  const [time, setTime] = useState(() => hospitalTimeOf());
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const parsed = Object.fromEntries(VITAL_FIELDS.map((f) => [f.key, parseVital(f, texts[f.key] ?? "")])) as Record<
    keyof VitalMeasurements,
    ReturnType<typeof parseVital>
  >;
  const problems: Partial<Record<string, string>> = {};
  for (const f of VITAL_FIELDS) if (parsed[f.key].problem) problems[f.key] = parsed[f.key].problem!;
  const sys = parsed.systolic_mmhg.value;
  const dia = parsed.diastolic_mmhg.value;
  if (!problems.systolic_mmhg && !problems.diastolic_mmhg) {
    if ((sys === null) !== (dia === null)) problems[sys === null ? "systolic_mmhg" : "diastolic_mmhg"] = "Blood pressure needs both numbers.";
    else if (sys !== null && dia !== null && sys <= dia) problems.systolic_mmhg = "Must be higher than the diastolic.";
  }
  const any = VITAL_FIELDS.some((f) => parsed[f.key].value !== null);
  const now = hospitalToday();
  const nowTime = hospitalTimeOf();
  if (!day) problems.day = "Choose the day.";
  else if (day > now || (day === now && time > nowTime)) problems.day = "Can't be in the future.";
  if (!time) problems.time = "Enter the time.";
  const nothing = !any ? "Enter at least one measurement." : null;

  const server: Record<string, string> = isApiError(error)
    ? Object.fromEntries((error as ApiError).fields.filter((f) => f.loc.length === 2).map((f) => [String(f.loc[1]), f.msg]))
    : {};
  const shown = (k: string) => (touched ? problems[k] : undefined) ?? server[k];
  const dirty = Object.values(texts).some((t) => t?.trim());

  const reset = () => {
    setTexts({});
    setDay(hospitalToday());
    setTime(hospitalTimeOf());
    setTouched(false);
    setError(null);
  };
  const close = (o: boolean) => {
    if (busy) return;
    if (!o) reset();
    onOpenChange(o);
  };

  const submit = async () => {
    setTouched(true);
    if (nothing || Object.values(problems).some(Boolean)) return;
    const body: Record<string, unknown> = { measured_at: hospitalInstant(day, time) };
    if (appointmentId) body.appointment_id = appointmentId;
    for (const f of VITAL_FIELDS) if (parsed[f.key].value !== null) body[f.key] = parsed[f.key].value;
    setBusy(true);
    setError(null);
    try {
      await api.post<VitalSigns>(`/patients/${patientId}/vitals`, body);
      void invalidateVitals(qc, patientId);
      toast.success("Vital signs recorded");
      setBusy(false);
      close(false);
    } catch (err) {
      setBusy(false);
      if (isApiError(err) && err.networkError) {
        void invalidateVitals(qc, patientId);
        onLost();
        close(false);
      } else setError(err);
    }
  };

  const input = (key: keyof VitalMeasurements) => {
    const f = VITAL_FIELDS.find((x) => x.key === key)!;
    const id = `vital-${key}`;
    return (
      <Field key={key} label={`${f.label} (${f.unit})`} htmlFor={id} error={shown(key)}>
        <Input
          id={id}
          inputMode={f.places ? "decimal" : "numeric"}
          autoComplete="off"
          value={texts[key] ?? ""}
          onChange={(e) => setTexts((t) => ({ ...t, [key]: e.target.value }))}
        />
      </Field>
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      dismissable={!busy}
      confirmDiscard={dirty}
      size="lg"
      title="Record vital signs"
      description={`For ${patientName}. Fill in the ones taken; leave the rest empty.`}
      footer={
        <>
          <Button variant="ghost" onClick={() => close(false)} disabled={busy}>
            Go back
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={busy}>
            Record
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} message={touched ? nothing : null} />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr 1fr", sm: "repeat(4, minmax(0, 1fr))" } }}>
          {input("systolic_mmhg")}
          {input("diastolic_mmhg")}
          {input("pulse_bpm")}
          {input("respiratory_rate")}
          {input("temperature_c")}
          {input("spo2_percent")}
          {input("blood_glucose_mmol_l")}
          {input("pain_score")}
          {input("weight_kg")}
          {input("height_cm")}
        </Box>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr 1fr", sm: "repeat(4, minmax(0, 1fr))" } }}>
          <Field label="Taken on" htmlFor="vital-day" error={shown("day") ?? server.measured_at}>
            <DateInput id="vital-day" value={day} max={now} onChange={(e) => setDay(e.target.value)} echo={false} />
          </Field>
          <Field label="At" htmlFor="vital-time" error={shown("time")} hint="Hospital time">
            <Input id="vital-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
        </Box>
      </Box>
    </Dialog>
  );
}
