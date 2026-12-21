"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { api, isApiError } from "@/api/client";
import { invalidateOverview } from "@/api/patientChart";
import type { Patient, PatientMergeResult } from "@/api/types";
import { Button, Dialog, FormError, Notice, PatientIdentity } from "@/components/ui";
import { patientKeys } from "./api";
import { PatientPicker } from "./PatientPicker";
import Box from "@mui/material/Box";
import { toast } from "sonner";

/**
 * "Merge into another patient" (guide 3.2, `patients:merge`): everything recorded on this
 * duplicate moves to the patient who stays, which can't be undone. The server refuses
 * while both are admitted, have overlapping visits or wait in one queue; its message is
 * shown as it comes. A merge is all or nothing, so after a lost connection the record is
 * read again to see whether it happened.
 */
export function MergePatientDialog({
  open,
  onOpenChange,
  duplicate,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  duplicate: Patient;
}) {
  const router = useRouter();
  const qc = useQueryClient();
  const [survivor, setSurvivor] = useState<Patient | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [unsure, setUnsure] = useState(false);
  const same = survivor?.id === duplicate.id;

  const reset = () => {
    setSurvivor(null);
    setConfirming(false);
    setError(null);
    setUnsure(false);
  };
  const close = (o: boolean) => {
    if (busy) return;
    if (!o) reset();
    onOpenChange(o);
  };

  const done = (to: { id: string; patient_number: string }) => {
    void qc.invalidateQueries({ queryKey: patientKeys.all });
    void invalidateOverview(qc);
    toast.success(`${duplicate.patient_number} merged into ${to.patient_number}`);
    reset();
    onOpenChange(false);
    router.push(`/patients/${to.id}`);
  };

  const merge = async () => {
    if (!survivor) return;
    setBusy(true);
    setError(null);
    setUnsure(false);
    try {
      const res = await api.post<PatientMergeResult>(`/patients/${duplicate.id}/merge`, { into_patient_id: survivor.id });
      setBusy(false);
      done(res.patient);
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        // All or nothing: the duplicate either points at the survivor now or nothing moved.
        try {
          const now = await api.get<Patient>(`/patients/${duplicate.id}`);
          setBusy(false);
          if (now.merged_into?.id === survivor.id) return done(now.merged_into);
          setError(new Error("The connection dropped before the merge happened. Nothing moved; you can try again."));
        } catch {
          setBusy(false);
          setUnsure(true);
        }
        return;
      }
      setBusy(false);
      setError(err);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      dismissable={!busy}
      size="lg"
      title={`Merge ${duplicate.patient_number} into another patient`}
      description="For a patient registered twice. Choose the record that stays; this one keeps its number but takes no new records."
      footer={
        confirming && survivor ? (
          <>
            <Button variant="ghost" onClick={() => setConfirming(false)} disabled={busy}>
              Go back
            </Button>
            <Button variant="danger" onClick={() => void merge()} loading={busy}>
              Merge into {survivor.patient_number}
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => setConfirming(true)} disabledReason={!survivor ? "Choose the patient who stays." : same ? "Choose another patient." : null}>
              Continue
            </Button>
          </>
        )
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        {unsure && (
          <Notice tone="caution" title="Not sure whether it merged">
            The connection dropped and the record couldn&apos;t be read again. Reload this page: if it shows
            &quot;Merged into&quot;, it&apos;s done.
          </Notice>
        )}
        <FormError error={error} />
        {confirming && survivor ? (
          <>
            <Notice tone="alert" title="This can't be undone">
              Everything recorded on {duplicate.patient_number} moves to {survivor.patient_number}: visits, history,
              prescriptions, bills and the rest. {survivor.patient_number} keeps its own details.
            </Notice>
            <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "1fr 1fr" } }}>
              <Box>
                <Box sx={{ typography: "caption", color: "text.muted", mb: 0.5 }}>Duplicate (moves)</Box>
                <PatientIdentity patient={duplicate} size="md" />
              </Box>
              <Box>
                <Box sx={{ typography: "caption", color: "text.muted", mb: 0.5 }}>Stays</Box>
                <PatientIdentity patient={survivor} size="md" />
              </Box>
            </Box>
          </>
        ) : (
          <PatientPicker
            value={survivor}
            onChange={setSurvivor}
            label="Find the patient who stays"
            autoFocus
            error={same ? "That's this patient. Choose the other record." : undefined}
          />
        )}
      </Box>
    </Dialog>
  );
}
