"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, isApiError } from "@/api/client";
import type { Appointment } from "@/api/types";
import { Button, Dialog, ErrorNotice, Field, FormError, Input, LoadingBlock, Notice } from "@/components/ui";
import { formatDay, formatTime } from "@/lib/time";
import { invalidateFrontDesk, useAppointments } from "./api";
import Box from "@mui/material/Box";
import { toast } from "sonner";

/**
 * Cancels every booking a patient still has (guide 3.2: offered once their death is
 * recorded). One request per booking, in turn; cancelling one already cancelled is
 * refused, never doubled, so going again after a failure is safe. Each failure shows
 * the server's words beside its visit.
 */
export function CancelVisitsDialog({
  open,
  onOpenChange,
  patientId,
  defaultReason,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  patientId: string;
  defaultReason: string;
}) {
  const qc = useQueryClient();
  const { data, error, refetch } = useAppointments({ patient_id: patientId, status: "scheduled", limit: 200 }, { enabled: open });
  const [reason, setReason] = useState(defaultReason);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Record<string, unknown>>({});
  const visits = [...(data?.items ?? [])].sort((a, b) => (a.start_at ?? a.queue_date).localeCompare(b.start_at ?? b.queue_date));
  const tooShort = reason.trim().length < 3;

  const run = async () => {
    if (tooShort) return;
    setBusy(true);
    const errors: Record<string, unknown> = {};
    let done = 0;
    for (const a of visits) {
      try {
        await api.post<Appointment>(`/appointments/${a.id}/cancel`, { reason: reason.trim() });
        done += 1;
      } catch (err) {
        errors[a.id] = err;
        if (isApiError(err) && err.networkError) break;
      }
    }
    setFailed(errors);
    setBusy(false);
    await invalidateFrontDesk(qc);
    if (done) toast.success(done === 1 ? "1 visit cancelled" : `${done} visits cancelled`);
    if (!Object.keys(errors).length) onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !busy && onOpenChange(o)}
      dismissable={!busy}
      title="Cancel the patient's upcoming visits"
      description="Their doctors' slots open up for others."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Keep them
          </Button>
          <Button
            variant="danger"
            onClick={() => void run()}
            loading={busy}
            disabledReason={!visits.length ? "No upcoming visits." : tooShort ? "Give a reason." : undefined}
          >
            {visits.length === 1 ? "Cancel 1 visit" : `Cancel ${visits.length} visits`}
          </Button>
        </>
      }
    >
      {error && !data ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : !data ? (
        <LoadingBlock label="Loading visits" />
      ) : visits.length === 0 ? (
        <Notice tone="calm">No visits are booked.</Notice>
      ) : (
        <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
          {data.total > visits.length && (
            <Notice tone="caution">Only the first {visits.length} of {data.total} are listed: run this again after.</Notice>
          )}
          <Box component="ul" sx={{ m: 0, pl: 2.5, "& li + li": { mt: 1 } }}>
            {visits.map((a) => (
              <li key={a.id}>
                {formatDay(a.queue_date)}
                {a.start_at ? `, ${formatTime(a.start_at)}` : ""} with {a.doctor.full_name}
                {failed[a.id] !== undefined && <FormError error={failed[a.id]} sx={{ mt: 0.5 }} />}
              </li>
            ))}
          </Box>
          <Field label="Reason" htmlFor="cancel-visits-reason" required error={tooShort ? "At least 3 characters." : undefined}>
            <Input id="cancel-visits-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </Box>
      )}
    </Dialog>
  );
}
