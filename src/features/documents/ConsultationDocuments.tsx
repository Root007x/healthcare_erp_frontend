"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/api/client";
import type { Certificate, ReferralLetter } from "@/api/types";
import { invalidateDocuments, usePatientCertificates, usePatientReferralLetters } from "@/api/medicalDocuments";
import { useAuth } from "@/auth/AuthProvider";
import { Button, ErrorNotice, LoadingBlock, Notice, ReasonDialog, Section } from "@/components/ui";
import { ReloadCheck } from "@/components/ReloadCheck";
import { CertificateDialog, ReferralLetterDialog, type IssueContext } from "./IssueDialogs";
import { DocumentList, type Doc } from "./shared";
import Box from "@mui/material/Box";
import DescriptionRounded from "@mui/icons-material/DescriptionRounded";
import ForwardToInboxRounded from "@mui/icons-material/ForwardToInboxRounded";

/** Cancelling a document: only the account that issued it, with a reason (guide 3.6). */
export function useCancelDocument() {
  const qc = useQueryClient();
  const [target, setTarget] = useState<Doc | null>(null);
  const confirm = async (reason: string) => {
    if (!target) return;
    const path = target.kind === "certificate" ? `/certificates/${target.doc.id}/cancel` : `/referral-letters/${target.doc.id}/cancel`;
    try {
      await api.post(path, { reason });
      toast.success(`${target.doc.number} cancelled`);
    } finally {
      // Also after an error: a lost answer may have saved it.
      void invalidateDocuments(qc);
    }
    setTarget(null);
  };
  const dialog = (
    <ReasonDialog
      open={!!target}
      onOpenChange={(o) => !o && setTarget(null)}
      title={target ? `Cancel ${target.doc.number}?` : "Cancel"}
      consequence={
        <>
          Its PDF will print &ldquo;not valid&rdquo;. It can&apos;t be undone: to correct a document, cancel it and issue a new
          one. A copy already handed over should be taken back.
        </>
      }
      confirmLabel={target?.kind === "certificate" ? "Cancel certificate" : "Cancel letter"}
      onConfirm={confirm}
    />
  );
  return { ask: setTarget, dialog };
}

export function useMayCancelDocument() {
  const { user, can } = useAuth();
  return (d: Certificate | ReferralLetter) => can("consultations:write") && !!user && d.issued_by.id === user.id;
}

/**
 * Certificates and referral letters from this consultation (guide 3.6). Issued by the
 * doctor who wrote it; read from the patient's lists (`consultations:read`).
 */
export function ConsultationDocuments({
  consultationId,
  patientId,
  patientName,
  visitDay,
  hasDiagnosis,
  canIssue,
}: {
  consultationId: string;
  patientId: string;
  patientName: string;
  visitDay: string | null;
  hasDiagnosis: boolean;
  /** The appointment's doctor, the consultation's author, with consultations:write. */
  canIssue: boolean;
}) {
  const certificates = usePatientCertificates(patientId);
  const letters = usePatientReferralLetters(patientId);
  const [open, setOpen] = useState<"certificate" | "letter" | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const cancel = useCancelDocument();
  const mayCancel = useMayCancelDocument();

  const ctx: IssueContext | null = visitDay
    ? { consultationId, patientName, visitDay, hasDiagnosis, onLost: () => setUnconfirmed(true) }
    : null;
  const error = certificates.error ?? letters.error;

  return (
    <Section
      title="Certificates and letters"
      actions={
        canIssue && ctx ? (
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
            <Button icon={<DescriptionRounded sx={{ fontSize: 16 }} aria-hidden />} onClick={() => setOpen("certificate")}>
              Certificate
            </Button>
            <Button icon={<ForwardToInboxRounded sx={{ fontSize: 16 }} aria-hidden />} onClick={() => setOpen("letter")}>
              Referral letter
            </Button>
          </Box>
        ) : undefined
      }
    >
      {unconfirmed && (
        <Notice tone="caution" title="We couldn't confirm the document was issued" sx={{ mb: 2 }}>
          The connection dropped before the hospital&apos;s system answered.{" "}
          <ReloadCheck>The list below has been reloaded: if the document is there, it was issued. Issue it again only if it isn&apos;t.</ReloadCheck>
        </Notice>
      )}
      {error && !(certificates.data && letters.data) ? (
        <ErrorNotice
          compact
          error={error}
          onRetry={() => {
            void certificates.refetch();
            void letters.refetch();
          }}
        />
      ) : !certificates.data || !letters.data ? (
        <LoadingBlock label="Loading certificates and letters" sx={{ py: 3 }} />
      ) : (
        <DocumentList
          certificates={certificates.data.filter((c) => c.consultation_id === consultationId)}
          letters={letters.data.filter((l) => l.consultation_id === consultationId)}
          mayCancel={mayCancel}
          onCancel={cancel.ask}
          empty={
            <Box component="p" sx={{ m: 0, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
              No certificates or letters from this consultation.
            </Box>
          }
        />
      )}
      {ctx && canIssue && (
        <>
          <CertificateDialog
            open={open === "certificate"}
            onOpenChange={(o) => setOpen(o ? "certificate" : null)}
            ctx={ctx}
          />
          <ReferralLetterDialog open={open === "letter"} onOpenChange={(o) => setOpen(o ? "letter" : null)} ctx={ctx} />
        </>
      )}
      {cancel.dialog}
    </Section>
  );
}
