"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Checkbox,
  DateTimeText,
  EmptyState,
  ErrorNotice,
  LoadingBlock,
  Table,
  TBody,
  TD,
  TH,
  THead,
  Toolbar,
  TR,
} from "@/components/ui";
import { usePatientPrescriptionList } from "@/api/prescriptions";
import { formatDosage, medicineLabel } from "@/lib/medicine";
import { PrescriptionStatusMark } from "./shared";
import Box from "@mui/material/Box";

/** The patient's prescriptions: active only unless cancelled ones are asked for (guide 3.8). */
export function PatientPrescriptionsTab({ patientId }: { patientId: string }) {
  const [includeCancelled, setIncludeCancelled] = useState(false);
  const { data, error, refetch, isFetching } = usePatientPrescriptionList(patientId, includeCancelled, {
    staleTime: 60_000,
  });

  return (
    <>
      <Toolbar>
        <Checkbox
          label="Show cancelled prescriptions"
          checked={includeCancelled}
          onChange={(e) => setIncludeCancelled(e.target.checked)}
        />
      </Toolbar>
      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : !data ? (
        <LoadingBlock label="Loading prescriptions" />
      ) : data.length === 0 ? (
        <EmptyState title={includeCancelled ? "No prescriptions" : "No active prescriptions"}>
          {includeCancelled ? undefined : "Cancelled prescriptions are hidden; tick the box above to include them."}
        </EmptyState>
      ) : (
        <Table aria-busy={isFetching || undefined}>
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
            Prescriptions
          </Box>
          <THead>
            <tr>
              <TH>Issued</TH>
              <TH>Doctor</TH>
              <TH>Medicines</TH>
              <TH>Status</TH>
            </tr>
          </THead>
          <TBody>
            {data.map((p) => (
              <TR key={p.id} muted={p.status === "cancelled"}>
                <TD>
                  <Box
                    component={Link}
                    href={`/prescriptions/${p.id}`}
                    sx={{
                      fontWeight: 500,
                      color: "primary.main",
                      textUnderlineOffset: "2px",
                      "&:hover": { textDecoration: "underline" },
                    }}
                  >
                    <DateTimeText iso={p.issued_at} />
                  </Box>
                </TD>
                <TD>{p.doctor.full_name}</TD>
                <TD>
                  <ul>
                    {p.items.map((it) => (
                      <li key={it.id}>
                        {medicineLabel(it.medicine)}
                        <Box component="span" sx={{ color: "text.muted" }}>
                          , {formatDosage(it)}
                        </Box>
                      </li>
                    ))}
                  </ul>
                </TD>
                <TD>
                  <PrescriptionStatusMark status={p.status} />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
