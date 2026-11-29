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

/* ---------------------------------------------------------- status marks */

/** A draft is a state, not a warning: neutral, so it never reads as "Waiting" (caution). */
const consultationTone: Record<ConsultationStatus, Tone> = { draft: "neutral", signed: "scrub" };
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
  if (!severity) return <span className="text-ink-3">Not recorded</span>;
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
          <Ident className="text-ink-2">{d.icd10_code}</Ident>
        </>
      )}
    </span>
  );
}

export function DiagnosisList({ diagnoses }: { diagnoses: Diagnosis[] }) {
  if (diagnoses.length === 0) return <p className="text-sm text-ink-3">No diagnosis recorded</p>;
  return (
    <ul className="space-y-1">
      {diagnoses.map((d, i) => (
        <li key={i} className="flex flex-wrap items-baseline gap-x-2">
          <span className="w-24 shrink-0 text-sm text-ink-2">{diagnosisKindLabel[d.kind]}</span>
          <DiagnosisText d={d} />
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------- consultation snapshot */

function Block({ label, children, empty }: { label: string; children: ReactNode; empty: boolean }) {
  return (
    <div className="border-t border-rule py-3 first:border-t-0 first:pt-0">
      <h3 className="text-sm font-semibold text-ink-2">{label}</h3>
      <div className="mt-1">{empty ? <span className="text-sm text-ink-3">Not recorded</span> : children}</div>
    </div>
  );
}

const textBlock = (v: string | null) => <p className="whitespace-pre-wrap break-words">{v}</p>;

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
              <span className="font-semibold">{medicineLabel(it.medicine)}</span>
              {it.medicine.generic_name && <span className="block text-sm text-ink-2">{it.medicine.generic_name}</span>}
              {it.instructions && <span className="block text-sm text-ink-2">{it.instructions}</span>}
            </TD>
            <TD>{it.dose}</TD>
            <TD>{routeLabel[it.route] ?? it.route}</TD>
            <TD className="tabular">{it.frequency}</TD>
            <TD className="whitespace-nowrap">{durationText(it.duration_days)}</TD>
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
            <TD align="right" className={it.remaining > 0 ? "font-semibold" : "text-ink-3"}>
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
  if (!data) return <LoadingBlock label="Checking what was dispensed" className="py-4" />;
  const any = data.lines.some((i) => i.dispensed > 0);
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-ink">
        {any ? "Part of this prescription was already dispensed" : "Nothing has been dispensed yet"}
      </p>
      {any && <DispensingTable status={data} />}
    </div>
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
  const { canAll } = useAuth();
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
    <div className="space-y-1 text-sm text-ink-2">
      <p>
        Issued by <Person person={prescription.issued_by} />, <DateTimeText iso={prescription.issued_at} />
      </p>
      {prescription.cancellation && (
        <p className="text-ink">
          Cancelled by <Person person={prescription.cancellation.cancelled_by} />,{" "}
          <DateTimeText iso={prescription.cancellation.cancelled_at} />: {prescription.cancellation.reason}
        </p>
      )}
    </div>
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
