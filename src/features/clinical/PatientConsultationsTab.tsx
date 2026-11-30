"use client";

import Link from "next/link";
import { DayText, EmptyState, ErrorNotice, LoadingBlock, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { usePatientConsultations } from "./api";
import { ConsultationStatusMark } from "./shared";
import Box from "@mui/material/Box";

/** The patient's consultations, newest first (guide 3.5). */
export function PatientConsultationsTab({ patientId }: { patientId: string }) {
  const { data, error, refetch } = usePatientConsultations(patientId);

  if (error) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!data) return <LoadingBlock label="Loading consultations" />;
  if (data.length === 0) {
    return (
      <EmptyState title="No consultations yet">
        A consultation is opened by the doctor once the patient is called in.
      </EmptyState>
    );
  }

  return (
    <Table>
      <Box
        component="caption"
        sx={{
          position: "absolute",
          width: "1px",
          height: "1px",
          p: 0,
          m: "-1px",
          overflow: "hidden",
          clip: "rect(0, 0, 0, 0)",
          whiteSpace: "nowrap",
          border: 0,
        }}
      >
        Consultations, newest first
      </Box>
      <THead>
        <tr>
          <TH>Visit</TH>
          <TH>Doctor</TH>
          <TH>Primary diagnosis</TH>
          <TH>Status</TH>
        </tr>
      </THead>
      <TBody>
        {data.map((c) => (
          <TR key={c.id}>
            <TD>
              {/* The summary has no appointment id: /consultations/[id] finds it and moves on. */}
              <Box
                component={Link}
                href={`/consultations/${c.id}`}
                sx={{
                  fontWeight: 500,
                  color: "primary.main",
                  textUnderlineOffset: "2px",
                  "&:hover": { textDecoration: "underline" },
                }}
              >
                <DayText day={c.visit_date} />
              </Box>
            </TD>
            <TD>{c.doctor.full_name}</TD>
            <TD>
              {c.primary_diagnosis ? (
                <Box component="span" sx={{ overflowWrap: "break-word" }}>
                  {c.primary_diagnosis}
                </Box>
              ) : (
                <Box component="span" sx={{ color: "text.muted" }}>
                  None recorded
                </Box>
              )}
            </TD>
            <TD>
              <ConsultationStatusMark status={c.status} />
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
