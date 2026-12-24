"use client";

import type { Doctor, FollowUp, ReferralListed } from "@/api/types";
import { useOpenFollowUps, usePendingReferrals } from "@/api/referrals";
import { useAuth } from "@/auth/AuthProvider";
import { Button, ErrorNotice, Field, LoadingBlock, Notice, Section, Select } from "@/components/ui";
import { formatDay } from "@/lib/time";
import Box from "@mui/material/Box";

/**
 * What a new visit is for (guide 3.3): an ordinary visit, the follow-up a doctor asked
 * for, or a referral. A visit booked without the link doesn't count, so when the
 * patient has an open one the desk is asked. The choice is "fu:<consultation id>",
 * "ref:<referral id>" or "" (ordinary).
 */
export function useVisitFor(patientId: string | undefined, today: string, preset: { followUp: string | null; referral: string | null; on: string | null }) {
  const { can } = useAuth();
  const enabled = !!patientId && can("appointments:read");
  const followUps = useOpenFollowUps(today, preset.followUp ? preset.on : null, enabled);
  const referrals = usePendingReferrals(today, preset.referral ? preset.on : null, enabled);
  const mine = {
    followUps: (followUps.data ?? []).filter((f) => f.patient.id === patientId),
    referrals: (referrals.data ?? []).filter((r) => r.patient.id === patientId),
  };
  const presetChoice = preset.followUp ? `fu:${preset.followUp}` : preset.referral ? `ref:${preset.referral}` : "";
  return {
    enabled,
    loading: enabled && (followUps.isPending || referrals.isPending),
    /** Nothing loaded for one of them, so the patient's may be missing from the choices. */
    error: (followUps.data ? null : followUps.error) ?? (referrals.data ? null : referrals.error),
    retry: () => {
      if (followUps.error) void followUps.refetch();
      if (referrals.error) void referrals.refetch();
    },
    presetChoice,
    ...mine,
  };
}

export type VisitForState = ReturnType<typeof useVisitFor>;

export function parseChoice(choice: string, v: VisitForState) {
  const followUp = choice.startsWith("fu:") ? (v.followUps.find((f) => `fu:${f.consultation_id}` === choice) ?? null) : null;
  const referral = choice.startsWith("ref:") ? (v.referrals.find((r) => `ref:${r.id}` === choice) ?? null) : null;
  return {
    followUp,
    referral,
    /** The body fields; an id from the link that isn't open any more is dropped. */
    body: {
      ...(followUp ? { follow_up_of: followUp.consultation_id } : {}),
      ...(referral ? { referral_id: referral.id } : {}),
    },
  };
}

/**
 * Why the visit can't be booked yet: booking before the lists are in, or with a linked
 * follow-up that didn't load, would make an ordinary visit without anyone noticing.
 */
export function visitForProblem(v: VisitForState, choice: string): string | null {
  if (v.loading) return "Checking for follow-ups and referrals.";
  if (v.error && choice && !parseChoice(choice, v).followUp && !parseChoice(choice, v).referral) {
    return "Load the follow-up or referral first, or book an ordinary visit.";
  }
  return null;
}

/** Why a referral can't be booked with this doctor and department, as the server would say (guide 3.3). */
export function referralMismatch(referral: ReferralListed | null, doctor: Doctor | null, departmentId: string | null): string | null {
  if (!referral || !doctor) return null;
  if (referral.to_doctor && referral.to_doctor.id !== doctor.id) {
    return `This referral is to ${referral.to_doctor.full_name}. Choose that doctor, or book an ordinary visit.`;
  }
  if (!doctor.departments.some((d) => d.id === referral.to_department.id)) {
    return `This referral is to ${referral.to_department.name}, where ${doctor.full_name} doesn't practise. Choose a doctor there.`;
  }
  if (departmentId && departmentId !== referral.to_department.id) {
    return `This referral is to ${referral.to_department.name}. Choose a time in that department.`;
  }
  return null;
}

/** The department a referral fixes, if the doctor practises there. */
export function referralDepartment(referral: ReferralListed | null, doctor: Doctor | null): string {
  if (!referral || !doctor) return "";
  return doctor.departments.some((d) => d.id === referral.to_department.id) ? referral.to_department.id : "";
}

export function followUpLabel(f: FollowUp) {
  return `Follow-up asked by ${f.doctor.full_name} on ${formatDay(f.visit_date)}, due ${formatDay(f.follow_up_date)}${f.state === "missed" ? " (missed)" : ""}`;
}

export function referralLabel(r: ReferralListed) {
  const to = r.to_doctor ? `${r.to_doctor.full_name}, ${r.to_department.name}` : `any doctor in ${r.to_department.name}`;
  return `${r.urgency === "urgent" ? "Urgent referral" : "Referral"} from ${r.from_doctor.full_name} to ${to}`;
}

function openSummary(followUps: number, referrals: number) {
  const parts = [
    followUps ? `${followUps === 1 ? "a follow-up" : `${followUps} follow-ups`} not yet booked` : "",
    referrals ? `${referrals === 1 ? "a referral" : `${referrals} referrals`} not yet booked` : "",
  ].filter(Boolean);
  return parts.join(" and ");
}

export function VisitForSection({
  v,
  choice,
  onChange,
  mismatch,
}: {
  v: VisitForState;
  choice: string;
  onChange: (choice: string) => void;
  mismatch: string | null;
}) {
  if (!v.enabled) return null;
  if (v.loading) {
    return (
      <Section title="This visit is">
        <LoadingBlock label="Checking for follow-ups and referrals" sx={{ py: 2 }} />
      </Section>
    );
  }
  if (v.error) {
    return (
      <Section title="This visit is">
        <ErrorNotice error={v.error} onRetry={v.retry} compact />
        <Box component="p" sx={{ mt: 1, mb: 0, typography: "body2", color: "text.secondary" }}>
          The patient&apos;s follow-ups and referrals couldn&apos;t be loaded. A visit booked now is an ordinary one and doesn&apos;t
          count for them.
        </Box>
        {choice !== "" && (
          <Button size="sm" sx={{ mt: 1 }} onClick={() => onChange("")}>
            Book an ordinary visit
          </Button>
        )}
      </Section>
    );
  }
  const options = v.followUps.length + v.referrals.length;
  const lostPreset = !!v.presetChoice && choice === v.presetChoice && !parseChoice(choice, v).followUp && !parseChoice(choice, v).referral;
  if (options === 0 && !lostPreset) return null;
  const select = (
    <Field label="Book it as" htmlFor="visit-for" sx={{ maxWidth: "640px" }}>
      <Select id="visit-for" value={lostPreset ? "" : choice} onChange={(e) => onChange(e.target.value)}>
        <option value="">An ordinary visit</option>
        {v.followUps.map((f) => (
          <option key={f.consultation_id} value={`fu:${f.consultation_id}`}>
            {followUpLabel(f)}
          </option>
        ))}
        {v.referrals.map((r) => (
          <option key={r.id} value={`ref:${r.id}`}>
            {referralLabel(r)}
          </option>
        ))}
      </Select>
    </Field>
  );
  return (
    <Section title="This visit is">
      <Box sx={{ "& > :not(:last-child)": { mb: 1.5 } }}>
        {lostPreset ? (
          <Notice tone="caution" title="That follow-up or referral isn't open any more">
            It may have been booked, seen or cancelled meanwhile. This books an ordinary visit unless you choose another below.
          </Notice>
        ) : (
          choice === "" && (
            <Notice tone="info" title="Is this the follow-up or referral visit?">
              This patient has {openSummary(v.followUps.length, v.referrals.length)}. A visit booked as an ordinary visit
              doesn&apos;t count for {options === 1 ? "it" : "them"}.
            </Notice>
          )
        )}
        {(options > 0 || lostPreset) && select}
        {mismatch && (
          <Box component="p" role="alert" sx={{ m: 0, fontSize: "0.875rem", color: "error.main" }}>
            {mismatch}
          </Box>
        )}
      </Box>
    </Section>
  );
}
