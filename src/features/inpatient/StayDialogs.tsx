"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { invalidateAdmissions } from "@/api/admissions";
import { api, isApiError } from "@/api/client";
import { usePatientOverview } from "@/api/patientChart";
import type { Admission, DischargeOutcome } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { bedName } from "@/components/inpatient";
import { Button, ConfirmDialog, Dialog, Field, FormError, Notice, PatientIdentity, Select, TextLink, fieldAria } from "@/components/ui";
import { dischargeOutcomeLabel, options } from "@/lib/labels";
import { hasSignedSummary, invalidateStayMoney, useDischargeSummary } from "./api";
import { BedPicker } from "./BedPicker";
import Box from "@mui/material/Box";

interface Props {
  admission: Admission;
  onClose: () => void;
  /** The connection dropped: the stay is reloaded and the page says to check it. */
  onLost: (what: string) => void;
}

/** Move the patient to another free bed; the old one is free at once. */
export function MoveDialog({ admission, onClose, onLost }: Props) {
  const qc = useQueryClient();
  const [bedId, setBedId] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const save = async () => {
    setTouched(true);
    if (!bedId) return;
    setBusy(true);
    setError(null);
    try {
      const a = await api.post<Admission>(`/admissions/${admission.id}/move`, { bed_id: bedId });
      void invalidateAdmissions(qc, admission.patient.id);
      toast.success(`Moved to ${a.bed ? bedName(a.bed) : "the new bed"}`);
      onClose();
    } catch (err) {
      setBusy(false);
      void invalidateAdmissions(qc, admission.patient.id);
      if (isApiError(err) && err.networkError) {
        onLost("the patient was moved");
        onClose();
      } else setError(err);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      dismissable={!busy}
      size="lg"
      title="Move to another bed"
      description={<PatientIdentity size="sm" patient={admission.patient} />}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Go back
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={busy}>
            Move patient
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} />
        {admission.bed && (
          <Box sx={{ typography: "body2" }}>
            Now in {bedName(admission.bed)}. Today counts as a day in the new bed.
          </Box>
        )}
        <BedPicker name="move-bed" value={bedId} onChange={setBedId} error={touched && !bedId ? "Choose a free bed." : undefined} saving={busy} />
      </Box>
    </Dialog>
  );
}

/**
 * The patient leaves: the bed is free and the bed days are billed on one invoice. "Died"
 * needs the death on record first, and is chosen for them once it is (guide 3.15).
 */
export function DischargeDialog({ admission, onClose, onLost }: Props) {
  const qc = useQueryClient();
  const { can, canAll } = useAuth();
  const summary = useDischargeSummary(admission.id, can("inpatient_care:read"));
  const unsigned = summary.data !== undefined && !hasSignedSummary(summary.data);
  const knowsDeaths = canAll("patients:read", "vital_records:read");
  const overview = usePatientOverview(admission.patient.id, knowsDeaths);
  const death = overview.data?.death ?? null;
  const [chosen, setChosen] = useState<DischargeOutcome | "">("");
  const outcome = chosen || (death ? "died" : "");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const problem = touched && !outcome ? "Choose how the stay ended." : undefined;

  const save = async () => {
    setTouched(true);
    if (!outcome) return;
    setBusy(true);
    setError(null);
    try {
      await api.post<Admission>(`/admissions/${admission.id}/discharge`, { outcome });
      reload();
      toast.success(`${admission.patient.full_name} discharged`, { description: "The bed days are billed. The billing desk settles the account." });
      onClose();
    } catch (err) {
      setBusy(false);
      if (isApiError(err) && err.networkError) {
        reload();
        onLost("the patient was discharged");
        onClose();
      } else setError(err);
    }
  };
  // The bed days became an invoice: what the patient owes changed too.
  const reload = () => void invalidateStayMoney(qc, admission.patient.id);

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      dismissable={!busy}
      title="Discharge the patient"
      description={<PatientIdentity size="sm" patient={admission.patient} />}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Go back
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={busy}>
            Discharge
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} />
        <div>
          The stay ends now and can&apos;t be reopened. {admission.bed ? `${bedName(admission.bed)} is free again, and the` : "The"} days in bed
          are billed on one invoice.
        </div>
        <Field label="How did the stay end?" htmlFor="discharge-outcome" required error={problem}>
          <Select {...fieldAria("discharge-outcome", problem)} value={outcome} onChange={(e) => setChosen(e.target.value as DischargeOutcome | "")}>
            <option value="">Choose…</option>
            {options(dischargeOutcomeLabel).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        {unsigned && (
          <Notice tone="caution" title="No signed discharge summary yet">
            The patient can still be discharged. Remind the doctor to write and sign it: without one, there is nothing to print for the patient.
          </Notice>
        )}
        {outcome === "died" && !death && (
          <Notice tone="caution" title="The death is recorded first">
            A doctor certifies it on the patient&apos;s chart, under{" "}
            <TextLink href={`/patients/${admission.patient.id}?tab=births-deaths`}>Births and death</TextLink>.
          </Notice>
        )}
      </Box>
    </Dialog>
  );
}

/** Undo an admission made by mistake: refused once anything was billed or deposited. */
export function CancelStayDialog({ admission, onClose, onLost }: Props) {
  const qc = useQueryClient();
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Cancel this admission?"
      description={<PatientIdentity size="sm" patient={admission.patient} />}
      consequence="Only for an admission made by mistake. Nothing is billed, the bed is free again, and the stay is kept as cancelled. This can't be undone."
      confirmLabel="Cancel admission"
      tone="danger"
      onConfirm={async () => {
        try {
          await api.post<Admission>(`/admissions/${admission.id}/cancel`);
        } catch (err) {
          if (!isApiError(err) || !err.networkError) throw err;
          void invalidateAdmissions(qc, admission.patient.id);
          onLost("the admission was cancelled");
          return;
        }
        void invalidateAdmissions(qc, admission.patient.id);
        toast.success(`${admission.number} cancelled`);
      }}
    />
  );
}
