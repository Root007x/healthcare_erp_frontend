"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { UrgentFinding } from "@/api/types";
import { useDoctors } from "@/api/lookups";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  ButtonLink,
  Checkbox,
  DateTimeText,
  EmptyState,
  ErrorNotice,
  Field,
  LoadingBlock,
  Notice,
  PageHeader,
  Select,
  StatusMark,
  Table,
  TBody,
  TD,
  TextLink,
  TH,
  THead,
  Toolbar,
  TR,
  apiErrorToast,
  fieldAria,
} from "@/components/ui";
import { reloaded } from "@/lib/lostWrite";
import { useSearchParamState } from "@/lib/hooks";
import { invalidateImaging, useUrgentFindings } from "./api";
import { examLabel } from "./shared";
import Box from "@mui/material/Box";

const READERS = ["imaging:read", "imaging:perform", "imaging:report"];

/**
 * Signed imaging reports with an urgent finding, for the doctor who ordered the exam
 * (guide 3.0; the email links here). Only that doctor's own account acknowledges one;
 * anyone else who reads imaging reports can look at a doctor's list.
 */
export function UrgentFindingsPage() {
  return (
    <Guard any={READERS}>
      <UrgentFindings />
    </Guard>
  );
}

function UrgentFindings() {
  const { doctorId, can } = useAuth();
  const [chosen, setChosen] = useSearchParamState("doctor");
  const [seenParam, setSeen] = useSearchParamState("seen");
  const includeSeen = seenParam === "1";
  // A doctor sees their own list unless they choose another; others must choose.
  const target = chosen || doctorId || null;
  const mine = !!doctorId && target === doctorId;
  const doctors = useDoctors();
  const findings = useUrgentFindings(chosen || null, includeSeen, !!target);
  const choosesDoctor = can("staff:read");

  return (
    <>
      <PageHeader
        title="Urgent imaging findings"
        description={
          mine
            ? "Signed reports with an urgent finding, from exams you ordered. Mark each as seen once you have acted on it."
            : "Signed reports with an urgent finding, by the doctor who ordered the exams. Only that doctor can mark them as seen."
        }
      />
      <Toolbar>
        {choosesDoctor && (
          <Field label="Doctor" htmlFor="urgent-doctor">
            <Select {...fieldAria("urgent-doctor")} value={chosen} onChange={(e) => setChosen(e.target.value || null)} sx={{ width: 260 }}>
              <option value="">{doctorId ? "Me" : "Choose a doctor"}</option>
              {(doctors.data ?? [])
                .filter((d) => d.id !== doctorId)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.full_name}
                  </option>
                ))}
            </Select>
          </Field>
        )}
        <Box sx={{ alignSelf: "flex-end", pb: 1 }}>
          <Checkbox checked={includeSeen} onChange={(e) => setSeen(e.target.checked ? "1" : null)} label="Include findings already seen" />
        </Box>
      </Toolbar>

      {!target ? (
        <EmptyState title="Choose a doctor">
          {choosesDoctor
            ? "Your account isn't linked to a doctor, so choose whose findings to look at."
            : "Your account isn't linked to a doctor. Ask an administrator to link it, or open reports from the patient's chart."}
        </EmptyState>
      ) : findings.error && !findings.data ? (
        <ErrorNotice error={findings.error} onRetry={() => findings.refetch()} />
      ) : !findings.data ? (
        <LoadingBlock label="Loading urgent findings" />
      ) : findings.data.length === 0 ? (
        <EmptyState title={includeSeen ? "No urgent findings" : "Nothing to review"}>
          {includeSeen ? "No signed report has an urgent finding." : "Every urgent finding has been seen."}
        </EmptyState>
      ) : (
        <UrgentTable rows={findings.data} mine={mine} />
      )}
    </>
  );
}

function UrgentTable({ rows, mine }: { rows: UrgentFinding[]; mine: boolean }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);

  const acknowledge = async (f: UrgentFinding) => {
    setBusy(f.item_id);
    try {
      await api.post(`/imaging-orders/${f.imaging_order_id}/items/${f.item_id}/acknowledge`, { version: f.version });
      toast.success(`${examLabel(f.exam_name, f.side)} for ${f.patient.full_name} marked as seen`);
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        void invalidateImaging(qc, f.patient.id);
        toast.error("We couldn't confirm it was marked as seen", {
          description: (await reloaded(qc)) ? "The list has been reloaded: check it." : "The list couldn't be reloaded either. Reload the page and check it.",
        });
      } else apiErrorToast(err);
    } finally {
      void invalidateImaging(qc, f.patient.id);
      setBusy(null);
    }
  };

  return (
    <Table label="Urgent imaging findings">
      <THead>
        <tr>
          <TH>Patient</TH>
          <TH>Exam</TH>
          <TH>Impression</TH>
          <TH>Signed</TH>
          <TH>{mine ? "Seen" : "Seen by the doctor"}</TH>
        </tr>
      </THead>
      <TBody>
        {rows.map((f) => {
          const label = examLabel(f.exam_name, f.side);
          return (
            <TR key={`${f.item_id}-${f.version}`} muted={!!f.acknowledgement}>
              <TD>
                <TextLink href={`/patients/${f.patient.id}?tab=imaging`}>{f.patient.full_name}</TextLink>
                <Box sx={{ typography: "caption", color: "text.secondary", fontFamily: "monospace" }}>{f.patient.patient_number}</Box>
              </TD>
              <TD>
                <Box sx={{ fontWeight: 500 }}>{label}</Box>
                <Box sx={{ typography: "caption", color: "text.secondary" }}>
                  {f.imaging_order_number}
                  {f.version > 1 ? ` · amended (version ${f.version})` : ""}
                </Box>
              </TD>
              <TD>
                <Box sx={{ typography: "body2", whiteSpace: "pre-wrap", maxWidth: 480 }}>{f.impression}</Box>
              </TD>
              <TD>
                <DateTimeText iso={f.signature.signed_at} />
                <Box sx={{ typography: "caption", color: "text.muted" }}>{f.signature.doctor.full_name}</Box>
              </TD>
              <TD>
                {f.acknowledgement ? (
                  <Box sx={{ typography: "body2" }}>
                    <DateTimeText iso={f.acknowledgement.acknowledged_at} />
                  </Box>
                ) : mine ? (
                  <Button
                    size="sm"
                    onClick={() => void acknowledge(f)}
                    loading={busy === f.item_id}
                    aria-label={`Mark ${label} for ${f.patient.full_name} as seen`}
                  >
                    Mark as seen
                  </Button>
                ) : (
                  <StatusMark tone="caution">Not yet</StatusMark>
                )}
              </TD>
            </TR>
          );
        })}
      </TBody>
    </Table>
  );
}

/** The doctor's home screen: urgent findings not yet acknowledged, if any. */
export function UrgentFindingsPanel() {
  const { can, doctorId } = useAuth();
  const enabled = !!doctorId && can("imaging:read");
  const findings = useUrgentFindings(null, false, enabled);
  if (!enabled || !findings.data || findings.data.length === 0) return null;
  const n = findings.data.length;
  return (
    <Box sx={{ mb: 3 }}>
      <Notice
        tone="alert"
        title={`${n} urgent imaging finding${n === 1 ? "" : "s"} to review`}
        action={
          <ButtonLink size="sm" href="/imaging/urgent-findings" aria-label="Review urgent imaging findings">
            Review
          </ButtonLink>
        }
      >
        {findings.data
          .slice(0, 3)
          .map((f) => `${f.patient.full_name}: ${examLabel(f.exam_name, f.side)}`)
          .join(" · ")}
        {n > 3 ? ` and ${n - 3} more` : ""}
      </Notice>
    </Box>
  );
}
