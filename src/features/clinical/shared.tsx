"use client";

import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type {
  HistoryCategory,
  ConsultationContent,
  ConsultationStatus,
  Diagnosis,
  DispensingStatus,
  HistoryStatus,
  Prescription,
  PrescriptionItem,
  PrescriptionStatus,
  Severity,
} from "@/api/types";
import { isApiError } from "@/api/client";
import { fetchPrescription } from "@/api/prescriptions";
import { useAuth } from "@/auth/AuthProvider";
import {
  DateTimeText,
  DayText,
  ErrorNotice,
  Ident,
  LoadingBlock,
  Notice,
  Person,
  ReasonDialog,
  StatusMark,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  type Tone,
} from "@/components/ui";
import {
  consultationStatusLabel,
  diagnosisKindLabel,
  historyStatusLabel,
  prescriptionStatusLabel,
  routeLabel,
  severityLabel,
} from "@/lib/labels";
import { durationText, medicineLabel } from "@/lib/medicine";
import { useDispensingStatus } from "@/api/prescriptions";
import { cancelPrescription, invalidatePrescriptions, isForbidden } from "./api";
import Box from "@mui/material/Box";

/* ---------------------------------------------------------- status marks */

/** A draft is unfinished work: caution until it is signed (owner decision, DESIGN.md). */
const consultationTone: Record<ConsultationStatus, Tone> = { draft: "caution", signed: "scrub" };
export function ConsultationStatusMark({ status }: { status: ConsultationStatus }) {
  return <StatusMark tone={consultationTone[status]}>{consultationStatusLabel[status]}</StatusMark>;
}

const prescriptionTone: Record<PrescriptionStatus, Tone> = { active: "scrub", cancelled: "muted" };
export function PrescriptionStatusMark({ status }: { status: PrescriptionStatus }) {
  return <StatusMark tone={prescriptionTone[status]}>{prescriptionStatusLabel[status]}</StatusMark>;
}

/**
 * "Active" reads scrub, as it does for every other record; an active allergy is alert,
 * the token DESIGN gives allergies. calm stays for booked and informational.
 */
const historyTone: Record<HistoryStatus, Tone> = { active: "scrub", resolved: "neutral", entered_in_error: "muted" };
export function HistoryStatusMark({ status, category }: { status: HistoryStatus; category?: HistoryCategory }) {
  const tone = status === "active" && category === "allergy" ? "alert" : historyTone[status];
  return <StatusMark tone={tone}>{historyStatusLabel[status]}</StatusMark>;
}

const severityTone: Record<Severity, Tone> = {
  mild: "neutral",
  moderate: "caution",
  severe: "alert",
  life_threatening: "alert",
};
export function SeverityMark({ severity }: { severity: Severity | null }) {
  if (!severity)
    return (
      <Box component="span" sx={{ color: "text.muted" }}>
        Not recorded
      </Box>
    );
  return <StatusMark tone={severityTone[severity]}>{severityLabel[severity]}</StatusMark>;
}

/* ------------------------------------------------------------- diagnoses */

export function DiagnosisText({ d }: { d: Diagnosis }) {
  return (
    <span>
      {d.description}
      {d.icd10_code && (
        <>
          {" "}
          <Ident sx={{ color: "text.secondary" }}>{d.icd10_code}</Ident>
        </>
      )}
    </span>
  );
}

export function DiagnosisList({ diagnoses }: { diagnoses: Diagnosis[] }) {
  if (diagnoses.length === 0)
    return (
      <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
        No diagnosis recorded
      </Box>
    );
  return (
    <Box component="ul" sx={{ "& > :not(:last-child)": { mb: 0.5 } }}>
      {diagnoses.map((d, i) => (
        <Box component="li" key={i} sx={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", columnGap: 1 }}>
          <Box
            component="span"
            sx={{ width: "96px", flexShrink: 0, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}
          >
            {diagnosisKindLabel[d.kind]}
          </Box>
          <DiagnosisText d={d} />
        </Box>
      ))}
    </Box>
  );
}

/* ------------------------------------------------- consultation snapshot */

function Block({ label, children, empty }: { label: string; children: ReactNode; empty: boolean }) {
  return (
    <Box sx={{ borderTop: 1, borderColor: "divider", py: 1.5, "&:first-of-type": { borderTop: 0, pt: 0 } }}>
      <Box component="h3" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500, color: "text.secondary" }}>
        {label}
      </Box>
      <Box sx={{ mt: 0.5 }}>
        {empty ? (
          <Box component="span" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
            Not recorded
          </Box>
        ) : (
          children
        )}
      </Box>
    </Box>
  );
}

const textBlock = (v: string | null) => (
  <Box component="p" sx={{ whiteSpace: "pre-wrap", overflowWrap: "break-word" }}>
    {v}
  </Box>
);

/** A read-only consultation version: the viewer and the history dialog. */
export function ConsultationSnapshot({ content }: { content: ConsultationContent }) {
  return (
    <div>
      <Block label="Chief complaint" empty={!content.chief_complaint}>
        {textBlock(content.chief_complaint)}
      </Block>
      <Block label="Symptoms" empty={!content.symptoms}>
        {textBlock(content.symptoms)}
      </Block>
      <Block label="Examination" empty={!content.examination}>
        {textBlock(content.examination)}
      </Block>
      <Block label="Diagnoses" empty={false}>
        <DiagnosisList diagnoses={content.diagnoses ?? []} />
      </Block>
      <Block label="Assessment and plan" empty={!content.assessment_plan}>
        {textBlock(content.assessment_plan)}
      </Block>
      <Block label="Follow-up" empty={!content.follow_up_date && !content.follow_up_instructions}>
        {content.follow_up_date && (
          <p>
            <DayText day={content.follow_up_date} long />
          </p>
        )}
        {content.follow_up_instructions && textBlock(content.follow_up_instructions)}
      </Block>
    </div>
  );
}

/* --------------------------------------------------- prescription items */

export function PrescriptionItemsTable({ items }: { items: PrescriptionItem[] }) {
  return (
    <Table>
      <THead>
        <tr>
          <TH>Medicine</TH>
          <TH>Dose</TH>
          <TH>Route</TH>
          <TH>Frequency</TH>
          <TH>Duration</TH>
          <TH align="right">Quantity</TH>
        </tr>
      </THead>
      <TBody>
        {items.map((it) => (
          <TR key={it.id}>
            <TD>
              <Box component="span" sx={{ fontWeight: 500 }}>
                {medicineLabel(it.medicine)}
              </Box>
              {it.medicine.generic_name && (
                <Box
                  component="span"
                  sx={{ display: "block", fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}
                >
                  {it.medicine.generic_name}
                </Box>
              )}
              {it.instructions && (
                <Box
                  component="span"
                  sx={{ display: "block", fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}
                >
                  {it.instructions}
                </Box>
              )}
            </TD>
            <TD>{it.dose}</TD>
            <TD>{routeLabel[it.route] ?? it.route}</TD>
            <TD sx={{ fontVariantNumeric: "tabular-nums" }}>{it.frequency}</TD>
            <TD sx={{ whiteSpace: "nowrap" }}>{durationText(it.duration_days)}</TD>
            <TD align="right">{it.quantity}</TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}

/* ------------------------------------------------------ dispensing status */

export function DispensingTable({ status }: { status: DispensingStatus }) {
  return (
    <Table>
      <THead>
        <tr>
          <TH>Medicine</TH>
          <TH align="right">Prescribed</TH>
          <TH align="right">Dispensed</TH>
          <TH align="right">Remaining</TH>
        </tr>
      </THead>
      <TBody>
        {status.lines.map((it) => (
          <TR key={it.prescription_item_id}>
            <TD>{medicineLabel(it.medicine)}</TD>
            <TD align="right">{it.prescribed}</TD>
            <TD align="right">{it.dispensed}</TD>
            <TD align="right" sx={it.remaining > 0 ? { fontWeight: 500 } : { color: "text.muted" }}>
              {it.remaining}
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}

function DispensingInline({ prescriptionId }: { prescriptionId: string }) {
  const { data, error } = useDispensingStatus(prescriptionId);
  if (isForbidden(error)) return null;
  if (error) return <ErrorNotice compact error={error} />;
  if (!data) return <LoadingBlock label="Checking what was dispensed" sx={{ py: 2 }} />;
  const any = data.lines.some((i) => i.dispensed > 0);
  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 1 } }}>
      <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500, color: "text.primary" }}>
        {any ? "Part of this prescription was already dispensed" : "Nothing has been dispensed yet"}
      </Box>
      {any && <DispensingTable status={data} />}
    </Box>
  );
}

/* ----------------------------------------------------- cancel prescription */

export function CancelPrescriptionDialog({
  prescription,
  open,
  onOpenChange,
}: {
  prescription: Prescription;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const { canAll, user } = useAuth();
  return (
    <ReasonDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Cancel prescription"
      description="Prescriptions never change: cancel this one and issue a new one if something needs correcting."
      confirmLabel="Cancel prescription"
      onConfirm={async (reason) => {
        try {
          await cancelPrescription(prescription.id, reason);
          toast.success("Prescription cancelled");
        } catch (err) {
          // It may be cancelled already: by a first try whose answer was lost, or by someone else.
          if (!isApiError(err) || !(err.networkError || err.status === 400 || err.status === 409)) throw err;
          const now = await fetchPrescription(prescription.id).catch(() => null);
          if (!now?.cancellation) throw err;
          const { cancelled_by, reason: given } = now.cancellation;
          if (cancelled_by.id === user?.id) toast.success("Prescription cancelled", { description: `Reason on record: ${given}` });
          else toast(`Already cancelled by ${cancelled_by.full_name ?? "someone else"}`, { description: given });
        } finally {
          invalidatePrescriptions(qc, {
            consultationId: prescription.consultation_id,
            patientId: prescription.patient.id,
            prescriptionId: prescription.id,
          });
        }
      }}
    >
      <Notice tone="caution">
        Anything already handed over stays dispensed and billed. The rest can no longer be dispensed.
      </Notice>
      {open && canAll("pharmacy:read", "prescriptions:read") && <DispensingInline prescriptionId={prescription.id} />}
    </ReasonDialog>
  );
}

/** "Issued by Dr X on ..." line, plus the cancellation if any. */
export function PrescriptionMeta({ prescription }: { prescription: Prescription }) {
  return (
    <Box
      sx={{ "& > :not(:last-child)": { mb: 0.5 }, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}
    >
      <p>
        Issued by <Person person={prescription.issued_by} />, <DateTimeText iso={prescription.issued_at} />
      </p>
      {prescription.cancellation && (
        <Box component="p" sx={{ color: "text.primary" }}>
          Cancelled by <Person person={prescription.cancellation.cancelled_by} />,{" "}
          <DateTimeText iso={prescription.cancellation.cancelled_at} />: {prescription.cancellation.reason}
        </Box>
      )}
    </Box>
  );
}

/** Small hook-free helper for "open / closed" dialogs keyed by an item. */
export function useDialogTarget<T>() {
  const [target, setTarget] = useState<T | null>(null);
  return {
    target,
    open: (t: T) => setTarget(t),
    props: {
      open: target !== null,
      onOpenChange: (o: boolean) => {
        if (!o) setTarget(null);
      },
    },
  };
}
