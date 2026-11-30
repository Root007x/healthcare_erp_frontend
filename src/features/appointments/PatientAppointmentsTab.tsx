"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Can } from "@/auth/AuthProvider";
import {
  AppointmentStatusMark,
  ButtonLink,
  DayText,
  EmptyState,
  ErrorNotice,
  LoadingBlock,
  Pagination,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { appointmentKindLabel } from "@/lib/labels";
import { formatTime } from "@/lib/time";
import { useAppointments } from "./api";
import { RowActions, useAppointmentDialogs } from "./actions";
import { appointmentPermits, useActionContext } from "./permits";
import { useAppointmentAction } from "./useAppointmentAction";
import Box from "@mui/material/Box";

const LIMIT = 20;

export function PatientAppointmentsTab({ patientId }: { patientId: string }) {
  const router = useRouter();
  const ctx = useActionContext();
  const [offset, setOffset] = useState(0);
  const { data, error, isPending, isFetching, refetch } = useAppointments(
    { patient_id: patientId, offset, limit: LIMIT },
    { keepPrevious: true },
  );
  const actions = useAppointmentAction();
  const { ask, dialogs } = useAppointmentDialogs(actions);

  if (error && !data) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (isPending) return <LoadingBlock label="Loading appointments" />;

  if (data.items.length === 0) {
    return (
      <EmptyState
        title="No appointments yet"
        action={
          <Can perm="appointments:manage">
            <ButtonLink href={`/appointments/new?patient=${patientId}`} variant="primary">
              Book appointment
            </ButtonLink>
          </Can>
        }
      />
    );
  }

  return (
    <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
      {error && <ErrorNotice error={error} onRetry={() => refetch()} compact sx={{ mb: 1.5 }} />}
      <Table>
        <THead>
          <tr>
            <TH>Day</TH>
            <TH>Time</TH>
            <TH>Doctor</TH>
            <TH>Department</TH>
            <TH>Status</TH>
            <TH>
              <Box
                component="span"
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
                Actions
              </Box>
            </TH>
          </tr>
        </THead>
        <TBody>
          {data.items.map((a) => (
            <TR
              key={a.id}
              data-appt-row={a.id}
              onClick={() => router.push(`/appointments/${a.id}`)}
              muted={a.status === "cancelled"}
              sx={
                a.status === "in_consultation"
                  ? {
                      bgcolor: "marker.container",
                      "&.MuiTableRow-hover:hover": { bgcolor: "marker.container" },
                      "& .MuiOutlinedInput-notchedOutline, & .MuiButton-outlined": { borderColor: "text.muted" },
                    }
                  : undefined
              }
            >
              <TD>
                <DayText day={a.queue_date} />
              </TD>
              <TD sx={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                {a.start_at ? (
                  formatTime(a.start_at)
                ) : (
                  <Box component="span" sx={{ color: "text.secondary" }}>
                    {appointmentKindLabel[a.kind]}
                  </Box>
                )}
                {a.queue_number != null && (
                  <Box component="span" sx={{ ml: 1, fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
                    No. {a.queue_number}
                  </Box>
                )}
              </TD>
              <TD>{a.doctor.full_name}</TD>
              <TD>{a.department.name}</TD>
              <TD>
                <AppointmentStatusMark status={a.status} />
              </TD>
              <TD onClick={(e) => e.stopPropagation()}>
                <RowActions appointment={a} permits={appointmentPermits(a, ctx)} actions={actions} ask={ask} />
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
      <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="appointments" />
      {dialogs}
    </Box>
  );
}
