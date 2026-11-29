"use client";

import { useRouter } from "next/navigation";
import { CalendarPlus, ChevronLeft, ChevronRight, UserPlus } from "lucide-react";
import type { AppointmentStatus } from "@/api/types";
import { useDoctors } from "@/api/lookups";
import { Can, useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  AppointmentStatusMark,
  Button,
  ButtonLink,
  DateInput,
  DayText,
  EmptyState,
  ErrorNotice,
  Field,
  IconButton,
  LoadingBlock,
  PageHeader,
  Pagination,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  Toolbar,
  TR,
} from "@/components/ui";
import { useOffset, useSearchParamState } from "@/lib/hooks";
import { appointmentStatusLabel, options } from "@/lib/labels";
import { addDays, formatTime, isValidDay } from "@/lib/time";
import { useAppointments } from "./api";
import { PatientCell, RowActions, useAppointmentDialogs } from "./actions";
import { appointmentPermits, useActionContext } from "./permits";
import { useAppointmentAction } from "./useAppointmentAction";

const LIMIT = 50;
const POLL_TODAY_MS = 45_000;

export function AppointmentsPage() {
  return (
    <Guard all={["appointments:read"]}>
      <AppointmentsList />
    </Guard>
  );
}

function AppointmentsList() {
  const router = useRouter();
  const { can } = useAuth();
  const ctx = useActionContext();
  const today = ctx.today;

  const [rawDate, setDate] = useSearchParamState("date", today);
  const date = isValidDay(rawDate) ? rawDate : today;
  const [doctorId, setDoctorId] = useSearchParamState("doctor");
  const [status, setStatus] = useSearchParamState("status");
  const [offset, setOffset] = useOffset();

  const doctors = useDoctors();
  const isToday = date === today;

  const { data, error, isPending, isFetching, refetch } = useAppointments(
    {
      date,
      doctor_id: doctorId || undefined,
      status: (status || undefined) as AppointmentStatus | undefined,
      offset,
      limit: LIMIT,
    },
    { refetchInterval: isToday ? POLL_TODAY_MS : false, keepPrevious: true },
  );

  const actions = useAppointmentAction();
  const { ask, dialogs } = useAppointmentDialogs(actions);

  const goTo = (day: string) => setDate(day, { offset: null });

  return (
    <>
      <PageHeader
        title="Appointments"
        actions={
          <Can perm="appointments:manage">
            <ButtonLink href="/appointments/new?mode=walk-in" icon={<UserPlus className="size-4" aria-hidden />}>
              Add walk-in
            </ButtonLink>
            <ButtonLink href="/appointments/new" variant="primary" icon={<CalendarPlus className="size-4" aria-hidden />}>
              Book appointment
            </ButtonLink>
          </Can>
        }
      />

      <Toolbar>
        <Field label="Day" htmlFor="appt-day">
          <div className="flex items-center gap-1">
            <IconButton label="Previous day" onClick={() => goTo(addDays(date, -1))}>
              <ChevronLeft className="size-4" />
            </IconButton>
            <DateInput
              id="appt-day"
              echo={false}
              value={date}
              min="1900-01-01"
              max="2999-12-31"
              onChange={(e) => e.target.value && goTo(e.target.value)}
              className="w-auto"
            />
            <IconButton label="Next day" onClick={() => goTo(addDays(date, 1))}>
              <ChevronRight className="size-4" />
            </IconButton>
            {!isToday && (
              <Button variant="ghost" size="sm" onClick={() => goTo(today)}>
                Today
              </Button>
            )}
          </div>
        </Field>
        {can("staff:read") && (
          <Field label="Doctor" htmlFor="appt-doctor" className="w-full sm:w-60">
            <Select id="appt-doctor" value={doctorId} onChange={(e) => setDoctorId(e.target.value, { offset: null })}>
              <option value="">All doctors</option>
              {doctors.data?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.full_name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Status" htmlFor="appt-status" className="w-full sm:w-48">
          <Select id="appt-status" value={status} onChange={(e) => setStatus(e.target.value, { offset: null })}>
            <option value="">Any status</option>
            {options(appointmentStatusLabel).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
      </Toolbar>

      <section aria-labelledby="appt-day-heading">
        <h2 id="appt-day-heading" tabIndex={-1} className="mb-2 text-sm font-normal text-ink-2">
          <DayText day={date} long />
          {isToday && <span className="text-ink-3"> (today)</span>}
          {data && (
            <span className="tabular">
              {" "}
              · {data.total} {data.total === 1 ? "appointment" : "appointments"}
            </span>
          )}
        </h2>

        {error && !data ? (
          <ErrorNotice error={error} onRetry={() => refetch()} />
        ) : isPending ? (
          <LoadingBlock label="Loading appointments" />
        ) : data.items.length === 0 ? (
          <EmptyState
            title={status || doctorId ? "No appointments match these filters" : "No appointments on this day"}
            action={
              <Can perm="appointments:manage">
                <ButtonLink href="/appointments/new" variant="primary">
                  Book appointment
                </ButtonLink>
              </Can>
            }
          >
            {status || doctorId ? "Try another doctor or status." : "Bookings and walk-ins for this day appear here."}
          </EmptyState>
        ) : (
          <div className={isFetching ? "opacity-70 transition-opacity" : undefined}>
            {error && <ErrorNotice error={error} onRetry={() => refetch()} compact className="mb-3" />}
            <Table label="Appointments">
              <THead>
                <tr>
                  <TH>Time</TH>
                  <TH>
                    <span aria-hidden>No.</span>
                    <span className="sr-only">Queue number</span>
                  </TH>
                  <TH>Patient</TH>
                  <TH>Doctor</TH>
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
                    <TD className="tabular whitespace-nowrap">
                      {a.start_at ? formatTime(a.start_at) : <span className="text-ink-2">Walk-in</span>}
                    </TD>
                    <TD className="tabular font-semibold">{a.queue_number ?? <span className="text-ink-3">–</span>}</TD>
                    <TD>
                      <PatientCell a={a} />
                    </TD>
                    <TD>
                      <span className="flex flex-col">
                        <span>{a.doctor.full_name}</span>
                        <span className="text-xs text-ink-3">{a.department.name}</span>
                      </span>
                    </TD>
                    <TD>
                      <AppointmentStatusMark status={a.status} />
                    </TD>
                    <TD onClick={(e) => e.stopPropagation()}>
                      <RowActions
                        appointment={a}
                        permits={appointmentPermits(a, ctx)}
                        actions={actions}
                        ask={ask}
                      />
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="appointments" />
          </div>
        )}
      </section>

      {dialogs}
    </>
  );
}
