"use client";

import Link from "next/link";
import {
  DateTimeText,
  DayText,
  EmptyState,
  ErrorNotice,
  LoadingBlock,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { diagnosisKindLabel } from "@/lib/labels";
import { usePatientConsultations } from "./api";
import { ConsultationStatusMark, DiagnosisText } from "./shared";

/** The patient's consultations, newest first (guide 3.5). */
export function PatientConsultationsTab({ patientId }: { patientId: string }) {
  const { data, error, refetch } = usePatientConsultations(patientId);

  if (error) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!data) return <LoadingBlock label="Loading consultations" />;
  if (data.length === 0) {
    return (
      <EmptyState title="No consultations yet">
        A consultation is opened by the doctor once the patient is called in.
      </EmptyState>
    );
  }

  return (
    <Table>
      <caption className="sr-only">Consultations, newest first</caption>
      <THead>
        <tr>
          <TH>Visit</TH>
          <TH>Doctor</TH>
          <TH>Chief complaint</TH>
          <TH>Primary diagnosis</TH>
          <TH>Status</TH>
        </tr>
      </THead>
      <TBody>
        {data.map((c) => (
          <TR key={c.id}>
            <TD>
              <Link
                href={`/appointments/${c.appointment_id}/consultation`}
                className="font-semibold text-scrub underline-offset-2 hover:underline"
              >
                <DayText day={c.visit_date} />
              </Link>
            </TD>
            <TD>{c.doctor.full_name}</TD>
            <TD className="max-w-[28ch]">
              <span className="line-clamp-2 break-words">{c.chief_complaint}</span>
            </TD>
            <TD>
              {c.primary_diagnosis ? (
                <>
                  <DiagnosisText d={c.primary_diagnosis} />
                  {c.primary_diagnosis.kind !== "primary" && (
                    <span className="block text-xs text-ink-3">{diagnosisKindLabel[c.primary_diagnosis.kind]}</span>
                  )}
                </>
              ) : (
                <span className="text-ink-3">None recorded</span>
              )}
            </TD>
            <TD>
              <ConsultationStatusMark status={c.status} />
              {c.signed_at && (
                <span className="block text-xs text-ink-3">
                  <DateTimeText iso={c.signed_at} />
                </span>
              )}
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
