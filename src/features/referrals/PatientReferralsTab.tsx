"use client";

import Link from "next/link";
import { usePatientReferrals } from "@/api/referrals";
import {
  DateTimeText,
  EmptyState,
  ErrorNotice,
  LoadingBlock,
  Person,
  StatusMark,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { ReferredTo, UrgencyMark } from "./shared";
import Box from "@mui/material/Box";

/** The patient's referrals, newest first (`consultations:read`, audited; guide 3.6). */
export function PatientReferralsTab({ patientId }: { patientId: string }) {
  const { data, error, refetch } = usePatientReferrals(patientId);
  if (error && !data) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!data) return <LoadingBlock label="Loading referrals" />;
  if (data.length === 0) {
    return <EmptyState title="No referrals">Referrals the doctors make from a consultation show here.</EmptyState>;
  }
  return (
    <Table label="Referrals">
      <THead>
        <tr>
          <TH>Referred</TH>
          <TH>From</TH>
          <TH>To</TH>
          <TH>Reason</TH>
          <TH>Consultation</TH>
        </tr>
      </THead>
      <TBody>
        {data.map((r) => (
          <TR key={r.id} muted={!!r.cancellation}>
            <TD sx={{ whiteSpace: "nowrap" }}>
              <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 0.5 }}>
                <DateTimeText iso={r.referred_at} />
                <UrgencyMark urgency={r.urgency} />
                {r.cancellation && <StatusMark tone="muted">Cancelled</StatusMark>}
              </Box>
            </TD>
            <TD>{r.from_doctor.full_name}</TD>
            <TD>
              <ReferredTo doctor={r.to_doctor} department={r.to_department} />
            </TD>
            <TD sx={{ maxWidth: "420px" }}>
              <Box component="span" sx={{ whiteSpace: "pre-wrap" }}>
                {r.reason}
              </Box>
              {r.cancellation && (
                <Box component="span" sx={{ display: "block", mt: 0.5, fontSize: "0.8125rem", color: "text.muted" }}>
                  Cancelled by <Person person={r.cancellation.cancelled_by} />: {r.cancellation.reason}
                </Box>
              )}
            </TD>
            <TD>
              <Box
                component={Link}
                href={`/consultations/${r.consultation_id}`}
                aria-label={`Open the consultation behind the referral to ${r.to_doctor ? r.to_doctor.full_name : r.to_department.name}`}
                sx={{ color: "primary.main", whiteSpace: "nowrap", "&:hover": { textDecoration: "underline" } }}
              >
                Open
              </Box>
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
