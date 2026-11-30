"use client";

import { useRouter } from "next/navigation";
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
import Box from "@mui/material/Box";
import ChevronLeftRounded from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightRounded from "@mui/icons-material/ChevronRightRounded";
import EventAvailableRounded from "@mui/icons-material/EventAvailableRounded";
import PersonAddRounded from "@mui/icons-material/PersonAddRounded";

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
            <ButtonLink
              href="/appointments/new?mode=walk-in"
              icon={<PersonAddRounded sx={{ fontSize: 16 }} aria-hidden />}
            >
              Add walk-in
            </ButtonLink>
            <ButtonLink
              href="/appointments/new"
              variant="primary"
              icon={<EventAvailableRounded sx={{ fontSize: 16 }} aria-hidden />}
            >
              Book appointment
            </ButtonLink>
          </Can>
        }
      />

      <Toolbar>
        <Field label="Day" htmlFor="appt-day">
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
            <IconButton label="Previous day" onClick={() => goTo(addDays(date, -1))}>
              <ChevronLeftRounded sx={{ fontSize: 16 }} />
            </IconButton>
            <DateInput
              id="appt-day"
              echo={false}
              value={date}
              min="1900-01-01"
              max="2999-12-31"
              onChange={(e) => e.target.value && goTo(e.target.value)}
              sx={{ width: "auto" }}
            />
            <IconButton label="Next day" onClick={() => goTo(addDays(date, 1))}>
              <ChevronRightRounded sx={{ fontSize: 16 }} />
            </IconButton>
            {!isToday && (
              <Button variant="ghost" size="sm" onClick={() => goTo(today)}>
                Today
              </Button>
            )}
          </Box>
        </Field>
        {can("staff:read") && (
          <Field label="Doctor" htmlFor="appt-doctor" sx={{ width: { xs: "100%", sm: "240px" } }}>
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
        <Field label="Status" htmlFor="appt-status" sx={{ width: { xs: "100%", sm: "192px" } }}>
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
        <Box
          component="h2"
          id="appt-day-heading"
          tabIndex={-1}
          sx={{ mb: 1, fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 400, color: "text.secondary" }}
        >
          <DayText day={date} long />
          {isToday && (
            <Box component="span" sx={{ color: "text.muted" }}>
              {" "}
              (today)
            </Box>
          )}
          {data && (
            <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
              {" "}
              · {data.total} {data.total === 1 ? "appointment" : "appointments"}
            </Box>
          )}
        </Box>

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
          <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
            {error && <ErrorNotice error={error} onRetry={() => refetch()} compact sx={{ mb: 1.5 }} />}
            <Table label="Appointments">
              <THead>
                <tr>
                  <TH>Time</TH>
                  <TH>
                    <span aria-hidden>No.</span>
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
                      Queue number
                    </Box>
                  </TH>
                  <TH>Patient</TH>
                  <TH>Doctor</TH>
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
                    <TD sx={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                      {a.start_at ? (
                        formatTime(a.start_at)
                      ) : (
                        <Box component="span" sx={{ color: "text.secondary" }}>
                          Walk-in
                        </Box>
                      )}
                    </TD>
                    <TD sx={{ fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>
                      {a.queue_number ?? (
                        <Box component="span" sx={{ color: "text.muted" }}>
                          –
                        </Box>
                      )}
                    </TD>
                    <TD>
                      <PatientCell a={a} />
                    </TD>
                    <TD>
                      <Box component="span" sx={{ display: "flex", flexDirection: "column" }}>
                        <span>{a.doctor.full_name}</span>
                        <Box component="span" sx={{ fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
                          {a.department.name}
                        </Box>
                      </Box>
                    </TD>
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
          </Box>
        )}
      </section>

      {dialogs}
    </>
  );
}
