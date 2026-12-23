"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError, type ApiError } from "@/api/client";
import type { Admission, DischargeSummary, DischargeSummaryContent, DischargeSummaryVersion } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { PdfButton } from "@/components/print/PdfButton";
import {
  Button,
  ConfirmDialog,
  DateInput,
  DateTimeText,
  DayText,
  Dialog,
  EmptyState,
  ErrorNotice,
  Field,
  FormError,
  Input,
  LoadingBlock,
  Notice,
  PatientIdentity,
  Person,
  Section,
  StatusMark,
  Textarea,
  fieldAria,
} from "@/components/ui";
import { fetchDischargeSummary, stayKeys, useDischargeSummary } from "./api";
import Box from "@mui/material/Box";

/**
 * The discharge summary (guide 3.15): any doctor writes, amends and signs it, before or
 * after the patient leaves. Every save is a new version; only a signed one prints, so
 * after an amendment the print stays the last signed version until it is signed again.
 */
export function SummaryTab({ admission }: { admission: Admission }) {
  const { can, doctorId } = useAuth();
  const qc = useQueryClient();
  const { data, error, refetch } = useDischargeSummary(admission.id);
  const [writing, setWriting] = useState(false);
  const [signing, setSigning] = useState<number | null>(null);
  const writes = !!doctorId && can("consultations:write");
  const reload = () => qc.invalidateQueries({ queryKey: stayKeys.summary(admission.id) });

  if (error && data === undefined) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (data === undefined) return <LoadingBlock label="Loading the discharge summary" />;

  const current = data?.versions.at(-1);
  const signed = data?.versions.filter((v) => v.signature).at(-1);
  const older = data?.versions.slice(0, -1).reverse() ?? [];

  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
      {current && signed && !current.signature && (
        <Notice tone="caution" title="An amended summary is waiting for a signature">
          Until a doctor signs version {current.version}, the printed summary is version {signed.version}.
        </Notice>
      )}
      <Section
        title="Discharge summary"
        actions={
          <>
            {current && (
              <PdfButton
                path={`/admissions/${admission.id}/discharge-summary/pdf`}
                filename={`${admission.number}-discharge-summary.pdf`}
                disabledReason={signed ? null : "It prints once a doctor signs it."}
              >
                {signed && signed !== current ? `Print version ${signed.version}` : "Print"}
              </PdfButton>
            )}
            {writes && (
              <Button variant={current ? "secondary" : "primary"} onClick={() => setWriting(true)}>
                {!current ? "Write the summary" : signed ? "Amend" : "Edit the draft"}
              </Button>
            )}
            {writes && current && !current.signature && (
              <Button variant="primary" onClick={() => setSigning(current.version)}>
                Sign
              </Button>
            )}
          </>
        }
      >
        {current ? (
          <Version version={current} />
        ) : (
          <EmptyState title="No discharge summary yet">What happened during the stay, for the patient and their next doctor.</EmptyState>
        )}
      </Section>
      {older.length > 0 && (
        <Section title="Earlier versions">
          <Box sx={{ "& > * + *": { mt: 1.5, pt: 1.5, borderTop: 1, borderColor: "divider" } }}>
            {older.map((v) => (
              <Box component="details" key={v.version}>
                <Box component="summary" sx={{ cursor: "pointer", typography: "body2" }}>
                  Version {v.version}, <DateTimeText iso={v.recorded_at} />, {v.signature ? "signed" : "never signed"}
                </Box>
                <Box sx={{ mt: 1.5 }}>
                  <Version version={v} />
                </Box>
              </Box>
            ))}
          </Box>
        </Section>
      )}
      {writing && <SummaryDialog admission={admission} summary={data} onClose={() => setWriting(false)} />}
      <ConfirmDialog
        open={signing !== null}
        onOpenChange={(o) => !o && setSigning(null)}
        title="Sign the discharge summary?"
        consequence={`Version ${signing ?? ""} becomes the one that prints. Changing it later needs a reason and a new signature.`}
        confirmLabel="Sign"
        onConfirm={async () => {
          try {
            // The version on screen: a 409 if someone saved a newer one (reloaded below).
            await api.post(`/admissions/${admission.id}/discharge-summary/sign`, { version: signing });
            toast.success("Discharge summary signed");
          } finally {
            void reload();
          }
        }}
      />
    </Box>
  );
}

const PARTS: { key: Exclude<keyof DischargeSummaryContent, "follow_up_date">; label: string }[] = [
  { key: "diagnosis", label: "Diagnosis" },
  { key: "hospital_course", label: "Hospital course" },
  { key: "procedures", label: "Procedures" },
  { key: "condition_at_discharge", label: "Condition at discharge" },
  { key: "home_medicines", label: "Medicines to take home" },
  { key: "advice", label: "Advice" },
];

function Version({ version: v }: { version: DischargeSummaryVersion }) {
  return (
    <>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 1.5, rowGap: 0.5, typography: "body2" }}>
        <StatusMark tone={v.signature ? "scrub" : "caution"}>{v.signature ? "Signed" : "Not signed"}</StatusMark>
        <Box component="span" sx={{ color: "text.secondary" }}>
          Version {v.version} by <Person person={v.recorded_by} />, <DateTimeText iso={v.recorded_at} />
          {v.signature && (
            <>
              . Signed by {v.signature.doctor.full_name}, <DateTimeText iso={v.signature.signed_at} />
            </>
          )}
        </Box>
      </Box>
      {v.change_reason && <Box sx={{ mt: 1, typography: "body2" }}>Why it was amended: {v.change_reason}</Box>}
      <Box component="dl" sx={{ m: 0, mt: 2, maxWidth: "80ch", "& dd + dt": { mt: 1.75 } }}>
        {PARTS.filter((p) => v[p.key]).map((p) => (
          <Part key={p.key} label={p.label}>
            {v[p.key]}
          </Part>
        ))}
        {v.follow_up_date && (
          <Part label="Follow-up">
            <DayText day={v.follow_up_date} />
          </Part>
        )}
      </Box>
    </>
  );
}

function Part({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <Box component="dt" sx={{ typography: "body2", color: "text.secondary" }}>
        {label}
      </Box>
      <Box component="dd" sx={{ m: 0, mt: 0.25, whiteSpace: "pre-line", overflowWrap: "anywhere" }}>
        {children}
      </Box>
    </>
  );
}

type Form = Record<keyof DischargeSummaryContent, string>;

const formOf = (v: DischargeSummaryVersion | undefined): Form => ({
  diagnosis: v?.diagnosis ?? "",
  hospital_course: v?.hospital_course ?? "",
  procedures: v?.procedures ?? "",
  condition_at_discharge: v?.condition_at_discharge ?? "",
  home_medicines: v?.home_medicines ?? "",
  advice: v?.advice ?? "",
  follow_up_date: v?.follow_up_date ?? "",
});

function SummaryDialog({ admission, summary, onClose }: { admission: Admission; summary: DischargeSummary | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const current = summary?.versions.at(-1);
  const everSigned = !!summary?.versions.some((v) => v.signature);
  const [start] = useState(() => ({ version: current?.version ?? 0, form: formOf(current) }));
  const [form, setForm] = useState<Form>(start.form);
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const keys = Object.keys(form) as (keyof Form)[];
  const changedMeanwhile = !!current && current.version !== start.version;
  const dirty = keys.some((k) => form[k].trim() !== start.form[k].trim());

  const long = (k: keyof Form, required = false) => {
    const n = form[k].trim().length;
    if (n === 0) return required ? "Write this part." : undefined;
    return n < 2 ? "Write at least 2 characters." : n > 10_000 ? `At most 10,000 characters (${n} now).` : undefined;
  };
  const problems: Record<string, string | undefined> = {
    diagnosis: long("diagnosis", true),
    hospital_course: long("hospital_course", true),
    procedures: long("procedures"),
    condition_at_discharge: form.condition_at_discharge.trim().length > 500 ? "At most 500 characters." : undefined,
    home_medicines: long("home_medicines"),
    advice: long("advice"),
    change_reason:
      everSigned && reason.trim().length < 3
        ? "Say why the signed summary changes (at least 3 characters)."
        : reason.trim().length > 500
          ? "At most 500 characters."
          : undefined,
  };
  const server: Record<string, string> = isApiError(error)
    ? Object.fromEntries((error as ApiError).fields.filter((f) => f.loc.length === 2).map((f) => [String(f.loc[1]), f.msg]))
    : {};
  const shown = (k: string) => (touched ? problems[k] : undefined) ?? server[k];

  const save = async () => {
    setTouched(true);
    if (Object.values(problems).some(Boolean)) return;
    // The whole summary each time: a part left empty is cleared.
    const content = Object.fromEntries(keys.map((k) => [k, form[k].trim() || null]));
    const based = current?.version ?? 0;
    setBusy(true);
    setError(null);
    const done = (text: string) => {
      toast.success(text, { description: "It prints once a doctor signs it." });
      onClose();
    };
    try {
      const saved = await api.put<DischargeSummary>(`/admissions/${admission.id}/discharge-summary`, {
        based_on_version: based,
        ...content,
        ...(everSigned ? { change_reason: reason.trim() } : {}),
      });
      qc.setQueryData(stayKeys.summary(admission.id), saved);
      done(`Version ${saved.versions.at(-1)!.version} saved`);
    } catch (err) {
      if (isApiError(err) && (err.networkError || err.status === 409)) {
        // A lost answer: see whether it landed. A 409: load the newer version, keep the text.
        const fresh = await fetchDischargeSummary(admission.id).catch(() => undefined);
        if (fresh !== undefined) qc.setQueryData(stayKeys.summary(admission.id), fresh);
        const latest = fresh?.versions.at(-1);
        if (
          err.networkError &&
          latest &&
          latest.version > based &&
          latest.recorded_by.id === user?.id &&
          keys.every((k) => (latest[k] ?? "") === form[k].trim())
        ) {
          done(`Version ${latest.version} saved`);
          return;
        }
      }
      setError(err);
      setBusy(false);
    }
  };

  const area = (k: keyof Form, label: string, rows: number, more: { required?: boolean; hint?: string } = {}) => (
    <Field label={label} htmlFor={`ds-${k}`} required={more.required} optional={!more.required} error={shown(k)} hint={more.hint}>
      <Textarea {...fieldAria(`ds-${k}`, shown(k), !!more.hint)} rows={rows} value={form[k]} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} />
    </Field>
  );

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      dismissable={!busy}
      confirmDiscard={dirty}
      size="xl"
      title={!current ? "Write the discharge summary" : everSigned ? "Amend the discharge summary" : "Edit the draft"}
      description={<PatientIdentity size="sm" patient={admission.patient} />}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Go back
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={busy}>
            {everSigned ? "Save the amendment" : "Save draft"}
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} />
        {changedMeanwhile && (
          <Notice tone="caution" title={`Version ${current.version} was saved meanwhile by ${current.recorded_by.full_name ?? "someone else"}`}>
            <Box sx={{ mt: 1 }}>
              <Version version={current} />
            </Box>
            <Box sx={{ mt: 1 }}>Compare your text with it. Saving now replaces it with version {current.version + 1}.</Box>
          </Notice>
        )}
        {everSigned && (
          <>
            <Notice tone="caution">A version is signed. The amendment needs signing again; until then the signed one prints.</Notice>
            <Field label="Why the signed summary changes" htmlFor="ds-reason" required error={shown("change_reason")}>
              <Input {...fieldAria("ds-reason", shown("change_reason"))} value={reason} onChange={(e) => setReason(e.target.value)} autoComplete="off" />
            </Field>
          </>
        )}
        {area("diagnosis", "Diagnosis", 2, { required: true })}
        {area("hospital_course", "Hospital course", 6, { required: true, hint: "What happened during the stay." })}
        {area("procedures", "Procedures", 2)}
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "2fr 1fr" } }}>
          <Field label="Condition at discharge" htmlFor="ds-condition" optional error={shown("condition_at_discharge")}>
            <Input
              {...fieldAria("ds-condition", shown("condition_at_discharge"))}
              value={form.condition_at_discharge}
              onChange={(e) => setForm((f) => ({ ...f, condition_at_discharge: e.target.value }))}
              autoComplete="off"
            />
          </Field>
          <Field label="Follow-up date" htmlFor="ds-follow-up" optional error={server.follow_up_date}>
            <DateInput id="ds-follow-up" value={form.follow_up_date} onChange={(e) => setForm((f) => ({ ...f, follow_up_date: e.target.value }))} />
          </Field>
        </Box>
        {area("home_medicines", "Medicines to take home", 4, {
          hint: "One per line, printed as written. The pharmacy can't dispense from this: write a prescription for that.",
        })}
        {area("advice", "Advice", 3)}
      </Box>
    </Dialog>
  );
}
