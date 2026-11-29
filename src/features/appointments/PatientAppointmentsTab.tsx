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
    <div className={isFetching ? "opacity-70 transition-opacity" : undefined}>
      {error && <ErrorNotice error={error} onRetry={() => refetch()} compact className="mb-3" />}
      <Table>
        <THead>
          <tr>
            <TH>Day</TH>
            <TH>Time</TH>
            <TH>Doctor</TH>
            <TH>Department</TH>
            <TH>Status</TH>
            <TH>
              <span className="sr-only">Actions</span>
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
              className={a.status === "in_consultation" ? "bg-marker-soft hover:bg-marker-soft [&_.border-control]:border-ink-3" : undefined}
            >
              <TD>
                <DayText day={a.queue_date} />
              </TD>
              <TD className="tabular whitespace-nowrap">
                {a.start_at ? formatTime(a.start_at) : <span className="text-ink-2">{appointmentKindLabel[a.kind]}</span>}
                {a.queue_number != null && <span className="ml-2 text-xs text-ink-3">No. {a.queue_number}</span>}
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
    </div>
  );
}
