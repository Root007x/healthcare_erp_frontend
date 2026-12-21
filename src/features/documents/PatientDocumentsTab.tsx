"use client";

import { usePatientCertificates, usePatientReferralLetters } from "@/api/medicalDocuments";
import { EmptyState, ErrorNotice, LoadingBlock, Section } from "@/components/ui";
import { useCancelDocument, useMayCancelDocument } from "./ConsultationDocuments";
import { DocumentList } from "./shared";

/** The patient's certificates and referral letters, newest first (`consultations:read`, audited). */
export function PatientDocumentsTab({ patientId }: { patientId: string }) {
  const certificates = usePatientCertificates(patientId);
  const letters = usePatientReferralLetters(patientId);
  const cancel = useCancelDocument();
  const mayCancel = useMayCancelDocument();
  const error = certificates.error ?? letters.error;

  if (error && !(certificates.data && letters.data)) {
    return (
      <ErrorNotice
        error={error}
        onRetry={() => {
          void certificates.refetch();
          void letters.refetch();
        }}
      />
    );
  }
  if (!certificates.data || !letters.data) return <LoadingBlock label="Loading certificates and letters" />;
  return (
    <Section>
      <DocumentList
        certificates={certificates.data}
        letters={letters.data}
        mayCancel={mayCancel}
        onCancel={cancel.ask}
        empty={
          <EmptyState title="No certificates or letters">
            The doctor issues them from the consultation. Cancelled ones stay here, struck through.
          </EmptyState>
        }
      />
      {cancel.dialog}
    </Section>
  );
}
