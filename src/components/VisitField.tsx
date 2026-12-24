"use client";

import type { Appointment } from "@/api/types";
import { usePatientVisits, visitLabel } from "@/api/visits";
import { Field, Select } from "@/components/ui";
import { hospitalToday } from "@/lib/time";

/** Which visit a record belongs to: undefined until the person chooses, "" for none. */
export type VisitChoice = string | undefined;

const HERE: readonly Appointment["status"][] = ["checked_in", "in_consultation", "completed"];
const linkable = (a: Appointment) => a.status !== "cancelled" && a.status !== "no_show" && a.queue_date <= hospitalToday();

/** The choice to send: what was chosen, else the visit the patient came for today. */
export function useVisitChoice(patientId: string, choice: VisitChoice, enabled: boolean) {
  const visits = usePatientVisits(patientId, enabled);
  const today = hospitalToday();
  const current = visits.data?.find((a) => a.queue_date === today && HERE.includes(a.status));
  return choice ?? current?.id ?? "";
}

/**
 * The visit a consent or vaccination belongs to (`appointment_id`, guide 3.2). Hidden when
 * the patient has had no visits, or the reader can't see appointments.
 */
export function VisitField({
  id,
  patientId,
  value,
  onChange,
}: {
  id: string;
  patientId: string;
  value: string;
  onChange: (appointmentId: string) => void;
}) {
  const visits = usePatientVisits(patientId);
  const offered = (visits.data ?? []).filter(linkable);
  if (offered.length === 0) return null;
  return (
    <Field label="Visit" htmlFor={id} optional hint="The appointment it belongs to.">
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Not part of a visit</option>
        {offered.map((a) => (
          <option key={a.id} value={a.id}>
            {visitLabel(a)}
          </option>
        ))}
      </Select>
    </Field>
  );
}
