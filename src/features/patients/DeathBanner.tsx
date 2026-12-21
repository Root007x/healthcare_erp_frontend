"use client";

import { useState } from "react";
import { usePatientOverview } from "@/api/patientChart";
import { useAuth } from "@/auth/AuthProvider";
import { Button, DateTimeText, Notice } from "@/components/ui";
import { CancelVisitsDialog } from "@/features/appointments/CancelVisitsDialog";

/**
 * Guide 3.2: once a death is recorded, show it prominently on the chart (the overview's
 * `death`, which needs `vital_records:read`) and offer to cancel the visits still booked:
 * the server refuses new ones and check-ins from now on.
 */
export function DeathBanner({ patientId }: { patientId: string }) {
  const { can } = useAuth();
  const { data } = usePatientOverview(patientId);
  const [cancelling, setCancelling] = useState(false);
  const death = data?.death;
  if (!death) return null;
  const mayCancel = can("appointments:manage");

  return (
    <>
      <Notice
        tone="alert"
        sx={{ mt: 2 }}
        title={
          <>
            Died <DateTimeText iso={death.died_at} /> ({death.number})
          </>
        }
        action={
          mayCancel ? (
            <Button size="sm" variant="secondary" onClick={() => setCancelling(true)}>
              Cancel upcoming visits
            </Button>
          ) : undefined
        }
      >
        The patient can&apos;t be booked, take a walk-in place or check in.
        {!mayCancel && " Visits still booked are cancelled by the front desk."}
      </Notice>
      {mayCancel && (
        <CancelVisitsDialog
          open={cancelling}
          onOpenChange={setCancelling}
          patientId={patientId}
          defaultReason="The patient has died"
        />
      )}
    </>
  );
}
