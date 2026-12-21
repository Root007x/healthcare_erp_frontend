"use client";

import type { FollowUpState, ReferralState, ReferralUrgency } from "@/api/types";
import { useReferral } from "@/api/referrals";
import {
  Button,
  DateTimeText,
  Dialog,
  ErrorNotice,
  KeyValues,
  LoadingBlock,
  Notice,
  PatientIdentity,
  Person,
  StatusMark,
  type Tone,
} from "@/components/ui";
import { followUpStateLabel, referralStateLabel } from "@/lib/labels";
import { daysBetween } from "@/lib/time";
import Box from "@mui/material/Box";

const followUpTone: Record<FollowUpState, Tone> = {
  due: "caution",
  booked: "calm",
  attended: "scrub",
  missed: "alert",
};

const referralTone: Record<ReferralState, Tone> = {
  pending: "caution",
  booked: "calm",
  seen: "scrub",
  cancelled: "muted",
};

export function FollowUpStateMark({ state }: { state: FollowUpState }) {
  return <StatusMark tone={followUpTone[state]}>{followUpStateLabel[state]}</StatusMark>;
}

export function ReferralStateMark({ state }: { state: ReferralState }) {
  return <StatusMark tone={referralTone[state]}>{referralStateLabel[state]}</StatusMark>;
}

/** Only urgent is marked; routine is the norm and stays quiet. */
export function UrgencyMark({ urgency }: { urgency: ReferralUrgency }) {
  return urgency === "urgent" ? <StatusMark tone="alert">Urgent</StatusMark> : null;
}

/** "Any doctor in Cardiology" or "Dr X, Cardiology". */
export function ReferredTo({ doctor, department }: { doctor: { full_name: string } | null; department: { name: string } }) {
  return (
    <Box component="span" sx={{ display: "flex", flexDirection: "column" }}>
      <span>{doctor ? doctor.full_name : "Any doctor"}</span>
      <Box component="span" sx={{ fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
        {department.name}
      </Box>
    </Box>
  );
}

/** Days from a range's start to its end, both included, for the 92-day limit. */
export function rangeProblem(from: string, to: string, max = 92): string | null {
  if (from > to) return "The first day must not be after the last.";
  if (daysBetween(from, to) >= max) return `Choose at most ${max} days.`;
  return null;
}

/**
 * The referral in full, with the doctor's reason (`GET /referrals/{id}`,
 * `consultations:read`). Each open is audited, so it is fetched only while open.
 */
export function ReferralDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { data: r, error, refetch } = useReferral(id);
  return (
    <Dialog
      open={!!id}
      onOpenChange={(o) => !o && onClose()}
      title="Referral"
      description={r ? <PatientIdentity patient={r.patient} size="sm" copy={false} /> : undefined}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {error && !r ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : !r ? (
        <LoadingBlock label="Loading the referral" sx={{ py: 3 }} />
      ) : (
        <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
          {r.cancellation && (
            <Notice tone="calm" title="Cancelled">
              {r.cancellation.reason} (<Person person={r.cancellation.cancelled_by} />,{" "}
              <DateTimeText iso={r.cancellation.cancelled_at} />)
            </Notice>
          )}
          <KeyValues
            columns={2}
            items={[
              { label: "From", value: r.from_doctor.full_name },
              { label: "To", value: <ReferredTo doctor={r.to_doctor} department={r.to_department} /> },
              { label: "Urgency", value: r.urgency === "urgent" ? <UrgencyMark urgency="urgent" /> : "Routine" },
              { label: "Referred", value: <DateTimeText iso={r.referred_at} /> },
            ]}
          />
          <Box>
            <Box component="h3" sx={{ m: 0, mb: 0.5, typography: "body2", fontWeight: 600 }}>
              Reason
            </Box>
            <Box component="p" sx={{ m: 0, whiteSpace: "pre-wrap" }}>
              {r.reason}
            </Box>
          </Box>
        </Box>
      )}
    </Dialog>
  );
}
