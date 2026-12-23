"use client";

import { usePatientAdmissions } from "@/api/admissions";
import { useAuth } from "@/auth/AuthProvider";
import { AdmissionStatusMark, bedName } from "@/components/inpatient";
import {
  ButtonLink,
  DateTimeText,
  EmptyState,
  ErrorNotice,
  LoadingBlock,
  Section,
  Table,
  TBody,
  TD,
  TextLink,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { dischargeOutcomeLabel } from "@/lib/labels";
import Box from "@mui/material/Box";

/** The chart's hospital stays (guide 3.15, `admissions:read`), newest first. */
export function PatientAdmissionsTab({ patientId }: { patientId: string }) {
  const { can } = useAuth();
  const { data, error, refetch } = usePatientAdmissions(patientId);
  const inHospital = data?.some((a) => a.status === "admitted");
  return (
    <Section
      title="Hospital stays"
      actions={can("admissions:manage") && data && !inHospital ? <ButtonLink href={`/admissions/new?patient=${patientId}`}>Admit</ButtonLink> : undefined}
    >
      {error && !data ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : !data ? (
        <LoadingBlock label="Loading hospital stays" />
      ) : data.length === 0 ? (
        <EmptyState title="Never admitted">Stays in a ward or cabin are listed here.</EmptyState>
      ) : (
        <Table label="Hospital stays">
          <THead>
            <tr>
              <TH>Stay</TH>
              <TH>Status</TH>
              <TH>Admitted</TH>
              <TH>Left</TH>
              <TH>Bed</TH>
              <TH>Doctor in charge</TH>
            </tr>
          </THead>
          <TBody>
            {data.map((a) => {
              const left = a.discharged_at ?? a.cancelled_at;
              const lastBed = a.bed ?? a.stays.at(-1)?.bed;
              return (
                <TR key={a.id} muted={a.status === "cancelled"}>
                  <TD sx={{ whiteSpace: "nowrap" }}>
                    <TextLink href={`/admissions/${a.id}`}>{a.number}</TextLink>
                  </TD>
                  <TD>
                    <AdmissionStatusMark status={a.status} />
                  </TD>
                  <TD>
                    <DateTimeText iso={a.admitted_at} />
                  </TD>
                  <TD>
                    {left ? <DateTimeText iso={left} /> : "Still in"}
                    {a.outcome && <Box sx={{ typography: "caption", color: "text.secondary" }}>{dischargeOutcomeLabel[a.outcome]}</Box>}
                  </TD>
                  <TD>{lastBed ? bedName(lastBed) : ""}</TD>
                  <TD>{a.doctor.full_name}</TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
    </Section>
  );
}
