"use client";

import Link from "next/link";
import {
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
import { usePatientConsultations } from "./api";
import { ConsultationStatusMark } from "./shared";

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
          <TH>Primary diagnosis</TH>
          <TH>Status</TH>
        </tr>
      </THead>
      <TBody>
        {data.map((c) => (
          <TR key={c.id}>
            <TD>
              {/* The summary has no appointment id: /consultations/[id] finds it and moves on. */}
              <Link
                href={`/consultations/${c.id}`}
                className="font-semibold text-scrub underline-offset-2 hover:underline"
              >
                <DayText day={c.visit_date} />
              </Link>
            </TD>
            <TD>{c.doctor.full_name}</TD>
            <TD>
              {c.primary_diagnosis ? (
                <span className="break-words">{c.primary_diagnosis}</span>
              ) : (
                <span className="text-ink-3">None recorded</span>
              )}
            </TD>
            <TD>
              <ConsultationStatusMark status={c.status} />
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
