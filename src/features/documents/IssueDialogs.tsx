"use client";

import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, isApiError, type ApiError } from "@/api/client";
import type { Certificate, CertificateKind, ReferralLetter } from "@/api/types";
import { certificatePdf, invalidateDocuments, letterPdf } from "@/api/medicalDocuments";
import { PdfButton } from "@/components/print/PdfButton";
import {
  Button,
  Checkbox,
  DateInput,
  Dialog,
  Field,
  FormError,
  Input,
  Notice,
  Select,
  Textarea,
  fieldAria,
} from "@/components/ui";
import { certificateKindLabel, options } from "@/lib/labels";
import { addDays, daysBetween, formatDay } from "@/lib/time";
import { certificateSummary } from "./shared";
import Box from "@mui/material/Box";

const MAX_DAYS_BEFORE_VISIT = 7;
const MAX_UNFIT_DAYS = 90;

export interface IssueContext {
  consultationId: string;
  patientName: string;
  /** The visit's hospital day: dates may start at most 7 days before it. */
  visitDay: string;
  /** Whether the saved consultation has diagnoses (the server copies those, not unsaved edits). */
  hasDiagnosis: boolean;
  /** A lost connection: the document may exist. Never resend (guide 9.3). */
  onLost: () => void;
}

/** 422s name a body field; anything else shows at the top through FormError. */
function fieldErrorsOf(error: unknown): Record<string, string> {
  return isApiError(error)
    ? Object.fromEntries((error as ApiError).fields.filter((f) => f.loc.length === 2).map((f) => [String(f.loc[1]), f.msg]))
    : {};
}

/** Shared flow: send once; on success show the number and the PDF button (a click, so the tab isn't blocked). */
function useIssue<T extends { id: string; number: string }>(path: string, onLost: () => void) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [issued, setIssued] = useState<T | null>(null);
  const send = async (body: object, close: () => void) => {
    setBusy(true);
    setError(null);
    try {
      const doc = await api.post<T>(path, body);
      void invalidateDocuments(qc);
      setIssued(doc);
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        void invalidateDocuments(qc);
        onLost();
        close();
      } else setError(err);
    } finally {
      setBusy(false);
    }
  };
  const reset = () => {
    setError(null);
    setIssued(null);
  };
  return { busy, error, issued, send, reset };
}

function IssuedBody({ number, summary, pdf }: { number: string; summary: ReactNode; pdf: string }) {
  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
      <Notice tone="calm" title={`${number} issued`}>
        {summary}
      </Notice>
      <Box component="p" sx={{ m: 0 }}>
        Open it to print or hand over. It never changes: to correct it, cancel it and issue a new one.
      </Box>
      <PdfButton path={pdf} filename={`${number}.pdf`} variant="primary">
        Open the PDF
      </PdfButton>
    </Box>
  );
}

/* ------------------------------------------------------------ certificate */

export function CertificateDialog({ open, onOpenChange, ctx }: { open: boolean; onOpenChange: (o: boolean) => void; ctx: IssueContext }) {
  const issue = useIssue<Certificate>(`/consultations/${ctx.consultationId}/certificates`, ctx.onLost);
  const earliest = addDays(ctx.visitDay, -MAX_DAYS_BEFORE_VISIT);
  const [kind, setKind] = useState<CertificateKind>("sick_leave");
  const [unfitFrom, setUnfitFrom] = useState(ctx.visitDay);
  const [unfitUntil, setUnfitUntil] = useState("");
  const [fitFrom, setFitFrom] = useState("");
  const [withUnfit, setWithUnfit] = useState(false);
  const [showDiagnosis, setShowDiagnosis] = useState(false);
  const [remarks, setRemarks] = useState("");
  const [touched, setTouched] = useState(false);

  const usesUnfit = kind === "sick_leave" || (kind === "fitness" && withUnfit);
  const unfitDays = usesUnfit && unfitFrom && unfitUntil && unfitUntil >= unfitFrom ? daysBetween(unfitFrom, unfitUntil) + 1 : null;
  const errors: Record<string, string | undefined> = {
    unfit_from: !usesUnfit
      ? undefined
      : !unfitFrom
        ? "Choose the first day unfit."
        : unfitFrom < earliest
          ? `At most ${MAX_DAYS_BEFORE_VISIT} days before the visit (${formatDay(earliest)}).`
          : undefined,
    unfit_until: !usesUnfit
      ? undefined
      : !unfitUntil
        ? "Choose the last day unfit."
        : unfitFrom && unfitUntil < unfitFrom
          ? "The last day can't be before the first."
          : unfitDays && unfitDays > MAX_UNFIT_DAYS
            ? `At most ${MAX_UNFIT_DAYS} days unfit; longer needs a new visit.`
            : undefined,
    fit_from:
      kind !== "fitness"
        ? undefined
        : !fitFrom
          ? "Choose the first day fit."
          : fitFrom < earliest
            ? `At most ${MAX_DAYS_BEFORE_VISIT} days before the visit (${formatDay(earliest)}).`
            : withUnfit && unfitUntil && fitFrom <= unfitUntil
              ? "Fit from must be after the last day unfit."
              : undefined,
    remarks: remarks.trim().length > 1000 ? "Keep it under 1000 characters." : undefined,
  };
  const server = fieldErrorsOf(issue.error);
  const shown = (k: string) => (touched ? errors[k] : undefined) ?? server[k];
  const dirty = !!remarks.trim() || !!unfitUntil || !!fitFrom;

  const reset = () => {
    setKind("sick_leave");
    setUnfitFrom(ctx.visitDay);
    setUnfitUntil("");
    setFitFrom("");
    setWithUnfit(false);
    setShowDiagnosis(false);
    setRemarks("");
    setTouched(false);
    issue.reset();
  };
  const close = (o: boolean) => {
    if (issue.busy) return;
    if (!o) reset();
    onOpenChange(o);
  };

  const submit = () => {
    setTouched(true);
    if (Object.values(errors).some(Boolean)) return;
    void issue.send(
      {
        kind,
        ...(usesUnfit ? { unfit_from: unfitFrom, unfit_until: unfitUntil } : {}),
        ...(kind === "fitness" ? { fit_from: fitFrom } : {}),
        show_diagnosis: showDiagnosis,
        ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
      },
      () => close(false),
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      dismissable={!issue.busy}
      confirmDiscard={!issue.issued && dirty}
      title={issue.issued ? "Certificate issued" : "Medical certificate"}
      description={`For ${ctx.patientName}, from the visit on ${formatDay(ctx.visitDay)}.`}
      footer={
        issue.issued ? (
          <Button variant="secondary" onClick={() => close(false)}>
            Done
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={() => close(false)} disabled={issue.busy}>
              Go back
            </Button>
            <Button variant="primary" onClick={submit} loading={issue.busy}>
              Issue certificate
            </Button>
          </>
        )
      }
    >
      {issue.issued ? (
        <IssuedBody number={issue.issued.number} summary={certificateSummary(issue.issued)} pdf={certificatePdf(issue.issued)} />
      ) : (
        <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
          <FormError error={issue.error} />
          <Field label="Kind" htmlFor="cert-kind" required sx={{ maxWidth: "320px" }}>
            <Select id="cert-kind" value={kind} onChange={(e) => setKind(e.target.value as CertificateKind)}>
              {options(certificateKindLabel).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>

          {kind === "attendance" && (
            <Box component="p" sx={{ m: 0, color: "text.secondary" }}>
              States that the patient attended on {formatDay(ctx.visitDay)}. No other dates.
            </Box>
          )}
          {kind === "fitness" && (
            <>
              <Field label="Fit to resume from" htmlFor="cert-fit" required error={shown("fit_from")}>
                <DateInput id="cert-fit" value={fitFrom} min={earliest} onChange={(e) => setFitFrom(e.target.value)} />
              </Field>
              <Checkbox
                label="Also state the period unfit before that"
                checked={withUnfit}
                onChange={(e) => setWithUnfit(e.target.checked)}
              />
            </>
          )}
          {usesUnfit && (
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 2 }}>
              <Field label="Unfit from" htmlFor="cert-unfit-from" required error={shown("unfit_from")}>
                <DateInput id="cert-unfit-from" value={unfitFrom} min={earliest} onChange={(e) => setUnfitFrom(e.target.value)} />
              </Field>
              <Field
                label="Unfit until"
                htmlFor="cert-unfit-until"
                required
                error={shown("unfit_until")}
                hint={unfitDays ? `${unfitDays} ${unfitDays === 1 ? "day" : "days"}, both included.` : "Included."}
              >
                <DateInput
                  id="cert-unfit-until"
                  value={unfitUntil}
                  min={unfitFrom || earliest}
                  onChange={(e) => setUnfitUntil(e.target.value)}
                />
              </Field>
            </Box>
          )}

          <Checkbox
            label="Print the diagnosis"
            hint={
              ctx.hasDiagnosis
                ? "Off by default: certificates often go to employers. Prints the diagnoses as last saved."
                : "The consultation has no saved diagnosis."
            }
            checked={showDiagnosis}
            disabled={!ctx.hasDiagnosis}
            onChange={(e) => setShowDiagnosis(e.target.checked)}
          />
          <Field label="Remarks" htmlFor="cert-remarks" optional error={shown("remarks")} hint={`${remarks.trim().length} of 1000 characters.`}>
            <Textarea
              {...fieldAria("cert-remarks", shown("remarks"), true)}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              maxLength={1000}
              rows={3}
            />
          </Field>
        </Box>
      )}
    </Dialog>
  );
}

/* ---------------------------------------------------------------- letter */

export function ReferralLetterDialog({ open, onOpenChange, ctx }: { open: boolean; onOpenChange: (o: boolean) => void; ctx: IssueContext }) {
  const issue = useIssue<ReferralLetter>(`/consultations/${ctx.consultationId}/referral-letters`, ctx.onLost);
  const [to, setTo] = useState("");
  const [urgent, setUrgent] = useState(false);
  const [reason, setReason] = useState("");
  const [summary, setSummary] = useState("");
  const [touched, setTouched] = useState(false);

  const t = { to: to.trim(), reason: reason.trim(), summary: summary.trim() };
  const errors: Record<string, string | undefined> = {
    referred_to: t.to.length < 2 ? "Name who or where, at least 2 characters." : t.to.length > 200 ? "Keep it under 200 characters." : undefined,
    reason: t.reason.length < 3 ? "Give the reason, at least 3 characters." : t.reason.length > 1000 ? "Keep it under 1000 characters." : undefined,
    clinical_summary: t.summary.length > 4000 ? "Keep it under 4000 characters." : undefined,
  };
  const server = fieldErrorsOf(issue.error);
  const shown = (k: string) => (touched ? errors[k] : undefined) ?? server[k];

  const reset = () => {
    setTo("");
    setUrgent(false);
    setReason("");
    setSummary("");
    setTouched(false);
    issue.reset();
  };
  const close = (o: boolean) => {
    if (issue.busy) return;
    if (!o) reset();
    onOpenChange(o);
  };
  const submit = () => {
    setTouched(true);
    if (Object.values(errors).some(Boolean)) return;
    void issue.send(
      {
        referred_to: t.to,
        urgency: urgent ? "urgent" : "routine",
        reason: t.reason,
        ...(t.summary ? { clinical_summary: t.summary } : {}),
      },
      () => close(false),
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      dismissable={!issue.busy}
      confirmDiscard={!issue.issued && !!(t.to || t.reason || t.summary)}
      size="lg"
      title={issue.issued ? "Referral letter issued" : "Referral letter"}
      description={`For ${ctx.patientName}, to someone outside this hospital. ${ctx.hasDiagnosis ? "The saved diagnoses are copied in." : "The consultation has no saved diagnosis yet."}`}
      footer={
        issue.issued ? (
          <Button variant="secondary" onClick={() => close(false)}>
            Done
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={() => close(false)} disabled={issue.busy}>
              Go back
            </Button>
            <Button variant="primary" onClick={submit} loading={issue.busy}>
              Issue letter
            </Button>
          </>
        )
      }
    >
      {issue.issued ? (
        <IssuedBody number={issue.issued.number} summary={`To ${issue.issued.referred_to}`} pdf={letterPdf(issue.issued)} />
      ) : (
        <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
          <FormError error={issue.error} />
          <Field label="To" htmlFor="letter-to" required error={shown("referred_to")} hint="Who or where, e.g. a doctor, department and hospital.">
            <Input id="letter-to" value={to} onChange={(e) => setTo(e.target.value)} maxLength={200} />
          </Field>
          <Checkbox label="Urgent" hint={`"URGENT" prints in the title.`} checked={urgent} onChange={(e) => setUrgent(e.target.checked)} />
          <Field label="Reason for referral" htmlFor="letter-reason" required error={shown("reason")} hint={`${t.reason.length} of 1000 characters.`}>
            <Textarea
              {...fieldAria("letter-reason", shown("reason"), true)}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={1000}
              rows={3}
            />
          </Field>
          <Field
            label="Clinical summary"
            htmlFor="letter-summary"
            optional
            error={shown("clinical_summary")}
            hint={`${t.summary.length} of 4000 characters.`}
          >
            <Textarea
              {...fieldAria("letter-summary", shown("clinical_summary"), true)}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              maxLength={4000}
              rows={6}
            />
          </Field>
        </Box>
      )}
    </Dialog>
  );
}
