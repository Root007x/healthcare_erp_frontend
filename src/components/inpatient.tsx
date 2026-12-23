"use client";

import { usePatientAdmissions } from "@/api/admissions";
import type { Admission, AdmissionStatus, BedRef } from "@/api/types";
import { Field, Select, StatusMark, type Tone } from "@/components/ui";
import { admissionStatusLabel } from "@/lib/labels";
import { formatDay, hospitalDayOf } from "@/lib/time";

const statusTone: Record<AdmissionStatus, Tone> = { admitted: "scrub", discharged: "neutral", cancelled: "muted" };

export function AdmissionStatusMark({ status }: { status: AdmissionStatus }) {
  return <StatusMark tone={statusTone[status]}>{admissionStatusLabel[status]}</StatusMark>;
}

/** "Male ward, bed M-03"; a cabin's label already says what it is. */
export function bedName(bed: BedRef): string {
  return `${bed.ward.name}, ${/^\p{L}{4,}/u.test(bed.label) ? "" : "bed "}${bed.label}`;
}

/** Which stay a record belongs to: undefined until the person chooses, "" for none. */
export type StayChoice = string | undefined;

/** The choice to send: what was chosen, else the stay the patient is in now. */
export function useStayChoice(patientId: string, choice: StayChoice, enabled: boolean) {
  const stays = usePatientAdmissions(patientId, enabled);
  const current = stays.data?.find((a) => a.status === "admitted");
  return choice ?? current?.id ?? "";
}

/**
 * The hospital stay a consent, birth or death belongs to (`admission_id`, guide 3.2).
 * Hidden when the patient has never been admitted, or the reader can't see admissions.
 */
export function StayField({
  id,
  patientId,
  value,
  onChange,
}: {
  id: string;
  patientId: string;
  value: string;
  onChange: (admissionId: string) => void;
}) {
  const stays = usePatientAdmissions(patientId);
  const offered = (stays.data ?? []).filter((a) => a.status !== "cancelled");
  if (offered.length === 0) return null;
  return (
    <Field label="Hospital stay" htmlFor={id} optional hint="The stay it belongs to.">
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Not part of a stay</option>
        {offered.map((a) => (
          <option key={a.id} value={a.id}>
            {stayOption(a)}
          </option>
        ))}
      </Select>
    </Field>
  );
}

function stayOption(a: Admission) {
  const from = formatDay(hospitalDayOf(a.admitted_at));
  return a.status === "admitted"
    ? `${a.number}: in hospital since ${from}`
    : `${a.number}: ${from} to ${a.discharged_at ? formatDay(hospitalDayOf(a.discharged_at)) : ""}`;
}
