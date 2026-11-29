"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Guard } from "@/components/shell/Guard";
import { ErrorNotice, LoadingBlock } from "@/components/ui";
import { clinicalKeys, useConsultation } from "./api";

/**
 * /consultations/[consultationId]: a patient's list of consultations names each one by
 * its id only (the summary has no appointment id), while the consultation screen lives
 * under its appointment. Reads the consultation once, seeds both caches the screen reads,
 * so opening it costs no second (audited) read, then moves on to it.
 */
export function ConsultationRedirect() {
  return (
    <Guard all={["consultations:read"]}>
      <Redirect />
    </Guard>
  );
}

function Redirect() {
  const { consultationId } = useParams<{ consultationId: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { data, error, refetch } = useConsultation(consultationId);

  useEffect(() => {
    if (!data) return;
    qc.setQueryData(clinicalKeys.consultationByAppointment(data.appointment_id), data);
    router.replace(`/appointments/${data.appointment_id}/consultation`);
  }, [data, qc, router]);

  if (error) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  return <LoadingBlock label="Opening the consultation" />;
}
