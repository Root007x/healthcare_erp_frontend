"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, isApiError, openPdf, type ApiError } from "@/api/client";
import { useAllStaff } from "@/api/lookups";
import type { Consent, ConsentDecision, ConsentKind, ConsentSigner } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { StayField, useStayChoice, type StayChoice } from "@/components/inpatient";
import { VisitField, useVisitChoice, type VisitChoice } from "@/components/VisitField";
import { Button, Checkbox, DateInput, Dialog, Field, FormError, Input, Notice, Select, Textarea } from "@/components/ui";
import { consentKindLabel, options } from "@/lib/labels";
import { hospitalInstant, hospitalTimeOf, hospitalToday } from "@/lib/time";
import { invalidateConsents } from "./api";
import Box from "@mui/material/Box";
import { toast } from "sonner";

/** What a new decision starts from: a refusal's kind and procedure, say. */
export interface ConsentPreset {
  kind: ConsentKind;
  procedure: string;
}

interface Form {
  kind: ConsentKind | "";
  procedure: string;
  risks: string;
  decision: ConsentDecision | "";
  signedBy: ConsentSigner;
  repName: string;
  repRelationship: string;
  witness: string;
  explainedBy: string;
  earlier: boolean;
  day: string;
  time: string;
  stay: StayChoice;
  visit: VisitChoice;
}

const initial = (preset: ConsentPreset | null, staffId: string | null): Form => ({
  kind: preset?.kind ?? "",
  procedure: preset?.procedure ?? "",
  risks: "",
  decision: "",
  signedBy: "patient",
  repName: "",
  repRelationship: "",
  witness: "",
  explainedBy: staffId ?? "",
  earlier: false,
  day: hospitalToday(),
  time: hospitalTimeOf(),
  stay: undefined,
  visit: undefined,
});

/**
 * Records a consent or refusal as signed (guide 3.2). Nothing on it can change later, so
 * the form is read back before it is sent. A representative signs for a child or a
 * patient who can't; the server refuses a representative's name otherwise. Once
 * recorded, the form prints for the signatures. A lost connection may have saved it:
 * the list reloads instead of resending (guide 9.3).
 */
export function RecordConsentDialog({
  open,
  onOpenChange,
  patientId,
  patientName,
  preset,
  onLost,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  patientId: string;
  patientName: string;
  preset: ConsentPreset | null;
  onLost: () => void;
}) {
  const qc = useQueryClient();
  const { staff: me } = useAuth();
  const staff = useAllStaff(false, open);
  const [form, setForm] = useState(() => initial(preset, me?.id ?? null));
  const [seen, setSeen] = useState({ open, preset });
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // Opened again, or for another refusal: start afresh (state reset during render).
  if (seen.open !== open || seen.preset !== preset) {
    setSeen({ open, preset });
    if (open) {
      setForm(initial(preset, me?.id ?? null));
      setTouched(false);
      setError(null);
    }
  }
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  const stayId = useStayChoice(patientId, form.stay, open);
  const todaysVisit = useVisitChoice(patientId, form.visit, open);
  // On a stay, today's visit isn't assumed: it counts only when chosen.
  const visitId = form.visit ?? (stayId ? "" : todaysVisit);

  const today = hospitalToday();
  const rep = form.signedBy === "representative";
  const len = (s: string, min: number, max: number, what: string) =>
    s.trim().length < min ? `${what}: at least ${min} characters.` : s.trim().length > max ? `At most ${max} characters.` : undefined;
  const problems: Record<string, string | undefined> = {
    kind: form.kind ? undefined : "Choose what it is for.",
    procedure: len(form.procedure, 3, 300, "Name it"),
    risks_explained: form.risks.trim().length > 2000 ? "At most 2000 characters." : undefined,
    decision: form.decision ? undefined : "Choose what the patient decided.",
    representative_name: rep ? len(form.repName, 2, 100, "Their name") : undefined,
    representative_relationship: rep ? len(form.repRelationship, 2, 50, "Say how they're related") : undefined,
    witness_name: form.witness.trim() ? len(form.witness, 2, 100, "The witness's name") : undefined,
    signed_at: !form.earlier
      ? undefined
      : !form.day || !form.time
        ? "Choose the day and time."
        : form.day > today || (form.day === today && form.time > hospitalTimeOf())
          ? "Can't be in the future."
          : undefined,
  };
  const server: Record<string, string> = isApiError(error)
    ? Object.fromEntries((error as ApiError).fields.filter((f) => f.loc.length === 2).map((f) => [String(f.loc[1]), f.msg]))
    : {};
  const shown = (k: string) => (touched ? problems[k] : undefined) ?? server[k];
  const dirty = !!(form.procedure.trim() || form.risks.trim() || form.decision);

  const close = (o: boolean) => {
    if (busy) return;
    onOpenChange(o);
  };

  const submit = async () => {
    setTouched(true);
    if (Object.values(problems).some(Boolean)) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api.post<Consent>(`/patients/${patientId}/consents`, {
        kind: form.kind,
        procedure: form.procedure.trim(),
        decision: form.decision,
        signed_by: form.signedBy,
        ...(form.risks.trim() ? { risks_explained: form.risks.trim() } : {}),
        ...(rep ? { representative_name: form.repName.trim(), representative_relationship: form.repRelationship.trim() } : {}),
        ...(form.witness.trim() ? { witness_name: form.witness.trim() } : {}),
        ...(form.explainedBy ? { explained_by_id: form.explainedBy } : {}),
        ...(stayId ? { admission_id: stayId } : {}),
        ...(visitId ? { appointment_id: visitId } : {}),
        ...(form.earlier ? { signed_at: hospitalInstant(form.day, form.time) } : {}),
      });
      void invalidateConsents(qc, patientId);
      const what = created.decision === "refused" ? "Refusal" : "Consent";
      toast.success(`${what} recorded`, {
        description: "Print the form for the signatures, then upload the signed scan.",
        action: {
          label: "Print form",
          onClick: () => void openPdf(`/consents/${created.id}/pdf`, "consent.pdf").catch(() => toast.error("The form didn't open. Print it from the list.")),
        },
        duration: 15_000,
      });
      setBusy(false);
      onOpenChange(false);
    } catch (err) {
      setBusy(false);
      if (isApiError(err) && err.networkError) {
        void invalidateConsents(qc, patientId);
        onLost();
        onOpenChange(false);
      } else setError(err);
    }
  };

  const clinicians = (staff.data ?? [])
    .filter((s) => s.is_active && (s.staff_type === "doctor" || s.staff_type === "nurse" || s.id === me?.id))
    .sort((a, b) => a.full_name.localeCompare(b.full_name));

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      dismissable={!busy}
      confirmDiscard={dirty}
      size="lg"
      title="Record a consent or refusal"
      description={`For ${patientName}. A consent can't be changed once recorded: read it back before you save.`}
      footer={
        <>
          <Button variant="ghost" onClick={() => close(false)} disabled={busy}>
            Go back
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={busy}>
            {form.decision === "refused" ? "Record refusal" : "Record consent"}
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "1fr 2fr" } }}>
          <Field label="For" htmlFor="consent-kind" required error={shown("kind")}>
            <Select id="consent-kind" value={form.kind} onChange={(e) => set("kind", e.target.value as ConsentKind | "")}>
              <option value="">Choose…</option>
              {options(consentKindLabel).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Procedure" htmlFor="consent-procedure" required error={shown("procedure")} hint="As it will print on the form.">
            <Input id="consent-procedure" value={form.procedure} onChange={(e) => set("procedure", e.target.value)} autoComplete="off" />
          </Field>
        </Box>
        <Field label="Risks explained" htmlFor="consent-risks" optional error={shown("risks_explained")}>
          <Textarea id="consent-risks" rows={3} value={form.risks} onChange={(e) => set("risks", e.target.value)} />
        </Field>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "1fr 1fr" } }}>
          <Field label="Decision" htmlFor="consent-decision" required error={shown("decision")}>
            <Select id="consent-decision" value={form.decision} onChange={(e) => set("decision", e.target.value as ConsentDecision | "")}>
              <option value="">Choose…</option>
              <option value="granted">Agrees (consent)</option>
              <option value="refused">Does not agree (refusal)</option>
            </Select>
          </Field>
          <Field label="Signed by" htmlFor="consent-signer" required hint="Someone for them: a parent for a child, say.">
            <Select id="consent-signer" value={form.signedBy} onChange={(e) => set("signedBy", e.target.value as ConsentSigner)}>
              <option value="patient">The patient</option>
              <option value="representative">Someone for them</option>
            </Select>
          </Field>
        </Box>
        {rep && (
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "2fr 1fr" } }}>
            <Field label="Representative's name" htmlFor="consent-rep" required error={shown("representative_name")}>
              <Input id="consent-rep" value={form.repName} onChange={(e) => set("repName", e.target.value)} autoComplete="off" />
            </Field>
            <Field label="Relationship" htmlFor="consent-rel" required error={shown("representative_relationship")} hint="E.g. mother.">
              <Input id="consent-rel" value={form.repRelationship} onChange={(e) => set("repRelationship", e.target.value)} autoComplete="off" />
            </Field>
          </Box>
        )}
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "1fr 1fr" } }}>
          <Field label="Explained by" htmlFor="consent-explained" optional>
            <Select id="consent-explained" value={form.explainedBy} onChange={(e) => set("explainedBy", e.target.value)}>
              <option value="">Not recorded</option>
              {clinicians.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name}
                  {s.designation ? `, ${s.designation}` : ""}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Witness" htmlFor="consent-witness" optional error={shown("witness_name")}>
            <Input id="consent-witness" value={form.witness} onChange={(e) => set("witness", e.target.value)} autoComplete="off" />
          </Field>
        </Box>
        <StayField id="consent-stay" patientId={patientId} value={stayId} onChange={(id) => set("stay", id)} />
        <VisitField id="consent-visit" patientId={patientId} value={visitId} onChange={(id) => set("visit", id)} />
        <Checkbox checked={form.earlier} onChange={(e) => set("earlier", e.target.checked)} label="Signed earlier, not just now" />
        {form.earlier && (
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "1fr 1fr", maxWidth: "420px" }}>
            <Field label="Signed on" htmlFor="consent-day" required error={shown("signed_at")}>
              <DateInput id="consent-day" value={form.day} max={today} onChange={(e) => set("day", e.target.value)} />
            </Field>
            <Field label="At" htmlFor="consent-time" required>
              <Input id="consent-time" type="time" value={form.time} onChange={(e) => set("time", e.target.value)} />
            </Field>
          </Box>
        )}
        {form.decision === "refused" && (
          <Notice tone="caution" title="Recording a refusal">
            The patient&apos;s refusal is kept on the chart. If they change their mind, record a new consent: a refusal
            is never withdrawn.
          </Notice>
        )}
      </Box>
    </Dialog>
  );
}
