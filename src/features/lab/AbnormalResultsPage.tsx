"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { AbnormalResult } from "@/api/types";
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
  Person,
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
import { priorityLabel } from "@/lib/labels";
import { invalidateLab, useAbnormalResults } from "./api";
import { FlagMark, referenceOf } from "./shared";
import Box from "@mui/material/Box";

const READERS = ["lab:read", "lab:process", "lab:verify"];

/**
 * Verified lab results with a value out of range, for the doctor who ordered them
 * (guide 3.0; the email links here). Only that doctor's own account marks one as seen;
 * anyone else who reads lab results can look at a doctor's list.
 */
export function AbnormalResultsPage() {
  return (
    <Guard any={READERS}>
      <AbnormalResults />
    </Guard>
  );
}

function AbnormalResults() {
  const { doctorId, can } = useAuth();
  const [chosen, setChosen] = useSearchParamState("doctor");
  const [seenParam, setSeen] = useSearchParamState("seen");
  const includeSeen = seenParam === "1";
  // A doctor sees their own list unless they choose another; others must choose.
  const target = chosen || doctorId || null;
  const mine = !!doctorId && target === doctorId;
  const doctors = useDoctors();
  const results = useAbnormalResults(chosen || null, includeSeen, !!target);
  const choosesDoctor = can("staff:read");

  return (
    <>
      <PageHeader
        title="Abnormal lab results"
        description={
          mine
            ? "Verified results with a value out of range, from tests you ordered. Mark each as seen once you have acted on it."
            : "Verified results with a value out of range, by the doctor who ordered the tests. Only that doctor can mark them as seen."
        }
      />
      <Toolbar>
        {choosesDoctor && (
          <Field label="Doctor" htmlFor="abnormal-doctor">
            <Select {...fieldAria("abnormal-doctor")} value={chosen} onChange={(e) => setChosen(e.target.value || null)} sx={{ width: 260 }}>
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
          <Checkbox checked={includeSeen} onChange={(e) => setSeen(e.target.checked ? "1" : null)} label="Include results already seen" />
        </Box>
      </Toolbar>

      {!target ? (
        <EmptyState title="Choose a doctor">
          {choosesDoctor
            ? "Your account isn't linked to a doctor, so choose whose results to look at."
            : "Your account isn't linked to a doctor. Ask an administrator to link it, or open results from the patient's chart."}
        </EmptyState>
      ) : results.error && !results.data ? (
        <ErrorNotice error={results.error} onRetry={() => results.refetch()} />
      ) : !results.data ? (
        <LoadingBlock label="Loading abnormal results" />
      ) : results.data.length === 0 ? (
        <EmptyState title={includeSeen ? "No abnormal results" : "Nothing to review"}>
          {includeSeen ? "No verified results out of range." : "Every abnormal result has been seen."}
        </EmptyState>
      ) : (
        <AbnormalTable rows={results.data} mine={mine} />
      )}
    </>
  );
}

export function AbnormalTable({ rows, mine, compact }: { rows: AbnormalResult[]; mine: boolean; compact?: boolean }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);

  const acknowledge = async (r: AbnormalResult) => {
    setBusy(r.item_id);
    try {
      await api.post(`/lab-orders/${r.lab_order_id}/items/${r.item_id}/acknowledge`, { version: r.version });
      toast.success(`${r.lab_test.name} for ${r.patient.full_name} marked as seen`);
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        void invalidateLab(qc, r.patient.id);
        toast.error("We couldn't confirm it was marked as seen", {
          description: (await reloaded(qc)) ? "The list has been reloaded: check it." : "The list couldn't be reloaded either. Reload the page and check it.",
        });
      } else apiErrorToast(err);
    } finally {
      void invalidateLab(qc, r.patient.id);
      setBusy(null);
    }
  };

  return (
    <Table label="Abnormal lab results">
      <THead>
        <tr>
          <TH>Patient</TH>
          <TH>Test</TH>
          <TH>Out of range</TH>
          {!compact && <TH>Verified</TH>}
          <TH>{mine ? "Seen" : "Seen by the doctor"}</TH>
        </tr>
      </THead>
      <TBody>
        {rows.map((r) => (
          <TR key={`${r.item_id}-${r.version}`} muted={!!r.acknowledgement}>
            <TD>
              <TextLink href={`/patients/${r.patient.id}?tab=lab`}>{r.patient.full_name}</TextLink>
              <Box sx={{ typography: "caption", color: "text.secondary", fontFamily: "monospace" }}>{r.patient.patient_number}</Box>
            </TD>
            <TD>
              <Box sx={{ fontWeight: 500 }}>{r.lab_test.name}</Box>
              <Box sx={{ typography: "caption", color: "text.secondary" }}>
                {r.lab_order_number}
                {r.version > 1 ? ` · amended (version ${r.version})` : ""}
              </Box>
              {r.priority === "urgent" && (
                <Box sx={{ mt: 0.5 }}>
                  <StatusMark tone="alert">{priorityLabel.urgent}</StatusMark>
                </Box>
              )}
            </TD>
            <TD>
              <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", "& > li + li": { mt: 0.5 } }}>
                {r.abnormal_values.map((v) => (
                  <Box component="li" key={v.name} sx={{ typography: "body2" }}>
                    {v.name}{" "}
                    <Box component="span" sx={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
                      {v.value}
                      {v.unit ? ` ${v.unit}` : ""}
                    </Box>
                    <FlagMark flag={v.flag} />
                    <Box component="span" sx={{ color: "text.secondary", ml: 1 }}>
                      ({referenceOf(v)})
                    </Box>
                  </Box>
                ))}
              </Box>
            </TD>
            {!compact && (
              <TD>
                <DateTimeText iso={r.verified_at} />
                <Box sx={{ typography: "caption", color: "text.muted" }}>
                  <Person person={r.verified_by} />
                </Box>
              </TD>
            )}
            <TD>
              {r.acknowledgement ? (
                <Box sx={{ typography: "body2" }}>
                  <DateTimeText iso={r.acknowledgement.acknowledged_at} />
                </Box>
              ) : mine ? (
                <Button
                  size="sm"
                  onClick={() => void acknowledge(r)}
                  loading={busy === r.item_id}
                  aria-label={`Mark ${r.lab_test.name} for ${r.patient.full_name} as seen`}
                >
                  Mark as seen
                </Button>
              ) : (
                <StatusMark tone="caution">Not yet</StatusMark>
              )}
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}

/** The doctor's home screen: abnormal results still to review, if any. */
export function AbnormalResultsPanel() {
  const { can, doctorId } = useAuth();
  const enabled = !!doctorId && can("lab:read");
  const results = useAbnormalResults(null, false, enabled);
  if (!enabled || !results.data || results.data.length === 0) return null;
  const n = results.data.length;
  return (
    <Box sx={{ mb: 3 }}>
      <Notice
        tone="caution"
        title={`${n} abnormal lab result${n === 1 ? "" : "s"} to review`}
        action={
          <ButtonLink size="sm" href="/lab/abnormal-results" aria-label="Review abnormal lab results">
            Review
          </ButtonLink>
        }
      >
        {results.data
          .slice(0, 3)
          .map((r) => `${r.patient.full_name}: ${r.lab_test.name}`)
          .join(" · ")}
        {n > 3 ? ` and ${n - 3} more` : ""}
      </Notice>
    </Box>
  );
}
