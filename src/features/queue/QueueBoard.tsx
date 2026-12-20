"use client";

import Link from "next/link";
import { useAuth } from "@/auth/AuthProvider";
import {
  AppointmentStatusMark,
  Button,
  ButtonLink,
  DayText,
  ErrorNotice,
  LoadingBlock,
  Notice,
  PatientIdentity,
  StatusMark,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  WithReason,
} from "@/components/ui";
import { useHospitalToday, useNow } from "@/lib/hooks";
import { formatTime } from "@/lib/time";
import { useAppointments } from "@/features/appointments/api";
import { PatientCell, RowActions, useAppointmentDialogs } from "@/features/appointments/actions";
import { appointmentPermits, type ActionContext } from "@/features/appointments/permits";
import { useAppointmentAction } from "@/features/appointments/useAppointmentAction";
import { useQueue } from "./api";
import { NowServing } from "./NowServing";
import { byNumber } from "./order";
import { useQueueAnnouncer } from "./useQueueAnnouncer";
import Box from "@mui/material/Box";
import ExpandMoreRounded from "@mui/icons-material/ExpandMoreRounded";
import PersonAddRounded from "@mui/icons-material/PersonAddRounded";

const TO_ARRIVE_POLL_MS = 45_000;

type Mode = "desk" | "doctor";

export function QueueBoard({ doctorId, mode }: { doctorId: string; mode: Mode }) {
  const { can, canAny, doctorId: myDoctorId } = useAuth();
  const queue = useQueue(doctorId);
  const today = useHospitalToday(queue.data?.date);
  const now = useNow(30_000);
  const canManage = can("appointments:manage");
  const canRead = can("appointments:read");
  const canQueue = canManage || myDoctorId === doctorId;
  const ctx: ActionContext = { today, now, canManage, doctorId: myDoctorId };

  const actions = useAppointmentAction();
  const { ask, dialogs } = useAppointmentDialogs(actions);
  const liveRef = useQueueAnnouncer(queue.data);

  const queueDate = queue.data?.date;
  const toArrive = useAppointments(
    { date: queueDate, doctor_id: doctorId, status: "scheduled", limit: 200 },
    { enabled: canRead && !!queueDate, refetchInterval: TO_ARRIVE_POLL_MS },
  );
  // Guide 11.5: a visit left in consultation on an earlier day stays open until completed.
  const open = useAppointments(
    { doctor_id: doctorId, status: "in_consultation", limit: 20 },
    { enabled: canRead && !!queueDate },
  );
  const earlier = (open.data?.items ?? []).filter((a) => !!queueDate && a.queue_date < queueDate);

  if (queue.error && !queue.data) return <ErrorNotice error={queue.error} onRetry={() => queue.refetch()} />;
  if (!queue.data) return <LoadingBlock label="Loading the queue" />;

  const q = queue.data;
  const current = q.in_consultation;
  // The server sends `waiting` in calling order: urgent first, then by number, then those
  // who weren't there when called (guide 3.4). Keep it; the numbers themselves never change.
  const waiting = q.waiting;
  const done = [...q.done].sort(byNumber);
  const arriving = toArrive.data?.items ?? [];
  const callBlocked = current
    ? `Queue number ${current.queue_number} is still with the doctor. Complete that visit first.`
    : null;
  const nextReason = callBlocked ?? (waiting.length === 0 ? "Nobody is waiting." : null);

  const counts = [
    `${waiting.length} waiting`,
    canRead && toArrive.data ? `${arriving.length} still to arrive` : null,
    `${done.length} done`,
  ].filter(Boolean);

  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 3 } }}>
      <Box
        ref={liveRef}
        aria-live="polite"
        aria-atomic="true"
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
      />

      {earlier.length > 0 && (
        <Notice
          tone="caution"
          title={
            mode === "doctor"
              ? "Complete your last patient from an earlier day"
              : earlier.length === 1
                ? "A visit from an earlier day is still open"
                : `${earlier.length} visits from earlier days are still open`
          }
        >
          <p>The hourly job doesn&apos;t close visits left with the doctor. Complete them so the record is right.</p>
          <Box component="ul" sx={{ mt: 1, "& > :not(:last-child)": { mb: 0.75 } }}>
            {earlier.map((a) => (
              <Box
                component="li"
                key={a.id}
                sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 1.5, rowGap: 0.5 }}
              >
                <Box
                  component={Link}
                  href={`/appointments/${a.id}`}
                  sx={{ fontWeight: 500, color: "text.primary", "&:hover": { textDecoration: "underline" } }}
                >
                  {a.patient.full_name}
                </Box>
                <Box component="span" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem" }}>
                  <DayText day={a.queue_date} />
                  {a.queue_number != null && (
                    <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
                      , number {a.queue_number}
                    </Box>
                  )}
                </Box>
                {canQueue && (
                  <Button
                    size="sm"
                    disabled={actions.isBusy(a.id)}
                    loading={actions.isBusy(a.id, "complete")}
                    onClick={() => actions.fire(a, "complete")}
                  >
                    Complete visit
                  </Button>
                )}
              </Box>
            ))}
          </Box>
        </Notice>
      )}

      {queue.error && <ErrorNotice error={queue.error} onRetry={() => queue.refetch()} compact />}

      <Box
        sx={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: 1.5 }}
      >
        <Box sx={{ minWidth: "0px" }}>
          <Box component="p" sx={{ fontWeight: 500, color: "text.primary" }}>
            <DayText day={q.date} long />
          </Box>
          <Box
            component="p"
            sx={{
              fontVariantNumeric: "tabular-nums",
              fontSize: "0.875rem",
              lineHeight: "1.3rem",
              color: "text.secondary",
            }}
          >
            {counts.join(", ")}
          </Box>
        </Box>
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
          {mode === "desk" && canManage && (
            <ButtonLink
              href={`/appointments/new?mode=walk-in&doctor=${doctorId}`}
              icon={<PersonAddRounded sx={{ fontSize: 16 }} aria-hidden />}
            >
              Add walk-in
            </ButtonLink>
          )}
          {canQueue && (
            <WithReason reason={nextReason}>
              <Button
                variant={mode === "doctor" && !current ? "primary" : "secondary"}
                size={mode === "doctor" ? "lg" : "md"}
                disabled={!!nextReason}
                loading={actions.isBusy(doctorId, "next")}
                onClick={() => void actions.callNext(doctorId)}
              >
                Call next patient
              </Button>
            </WithReason>
          )}
        </Box>
      </Box>

      <NowServing
        current={current}
        mode={mode}
        waitingCount={waiting.length}
        canComplete={current ? appointmentPermits(current, ctx).complete.show : false}
        canOpenConsultation={canAny("consultations:read", "consultations:write")}
        actions={actions}
        // One step, as before the extraction: no confirmation, focus stays put.
        onComplete={(a) => actions.fire(a, "complete")}
        canSendBack={current ? appointmentPermits(current, ctx).backToWaiting.show : false}
        onSendBack={(a) => actions.fire(a, "back-to-waiting")}
      />

      <section aria-labelledby="waiting-heading">
        <Box
          component="h2"
          id="waiting-heading"
          sx={{
            mb: 1,
            display: "flex",
            alignItems: "baseline",
            gap: 1,
            fontSize: "1.075rem",
            lineHeight: "1.5rem",
            fontWeight: 500,
          }}
        >
          Waiting{" "}
          <Box
            component="span"
            sx={{
              fontVariantNumeric: "tabular-nums",
              fontSize: "0.95rem",
              lineHeight: "1.45rem",
              fontWeight: 500,
              color: "text.muted",
            }}
          >
            {waiting.length}
          </Box>
        </Box>
        {waiting.length === 0 ? (
          <Box
            component="p"
            sx={{
              borderRadius: "12px",
              border: 1,
              borderStyle: "dashed",
              borderColor: "outline.strong",
              px: 2,
              py: 2.5,
              fontSize: "0.875rem",
              lineHeight: "1.3rem",
              color: "text.secondary",
            }}
          >
            Nobody is waiting. Checked-in patients and walk-ins appear here in calling order: urgent patients
            first.
          </Box>
        ) : (
          <Box
            component="ol"
            sx={{
              "& > :not(:last-child)": { borderBottom: 1, borderColor: "divider" },
              borderRadius: "12px",
              border: 1,
              borderColor: "divider",
              bgcolor: "background.paper",
            }}
          >
            {waiting.map((a, i) => {
              // No wait time: the queue's appointments don't say when they checked in
              // (only GET /appointments/{id} does, one appointment per request).
              return (
                <Box
                  component="li"
                  key={a.id}
                  data-appt-row={a.id}
                  sx={{
                    // Urgent patients carry the alert colour down their edge as well as the label.
                    boxShadow: a.urgent ? "inset 4px 0 0 var(--mui-palette-error-main)" : undefined,
                    display: "grid",
                    gridTemplateColumns: { xs: "3.75rem minmax(0,1fr)", sm: "5.5rem minmax(0,1fr) auto" },
                    alignItems: "center",
                    columnGap: 2,
                    rowGap: 1,
                    px: { xs: 2, sm: 2.5 },
                    py: 1.5,
                  }}
                >
                  <Box
                    component="span"
                    sx={{
                      fontSize: { xs: "2.25rem", sm: "3rem" },
                      lineHeight: { xs: 1, sm: 1 },
                      fontWeight: 800,
                      fontVariantNumeric: "tabular-nums",
                      color: "text.primary",
                    }}
                  >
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
                      Queue number{" "}
                    </Box>
                    {a.queue_number ?? "–"}
                  </Box>
                  <Box sx={{ minWidth: "0px" }}>
                    <PatientIdentity patient={a.patient} href={`/appointments/${a.id}`} copy={false} />
                    <Box
                      component="p"
                      sx={{
                        fontVariantNumeric: "tabular-nums",
                        fontSize: "0.875rem",
                        lineHeight: "1.3rem",
                        color: "text.secondary",
                      }}
                    >
                      {/* "Next" leads the booking line: beside a two-line identity it floated free. */}
                      {i === 0 && (
                        <Box component="span" sx={{ fontWeight: 500, color: "text.primary" }}>
                          Next ·{" "}
                        </Box>
                      )}
                      {a.kind === "walk_in" || !a.start_at ? "Walk-in" : `Booked for ${formatTime(a.start_at)}`}
                    </Box>
                    {(a.urgent || a.stepped_out_at) && (
                      <Box sx={{ mt: 0.5, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
                        {a.urgent && <StatusMark tone="alert">Urgent</StatusMark>}
                        {a.stepped_out_at && (
                          <Box component="span" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
                            Wasn&apos;t there when called at {formatTime(a.stepped_out_at)}
                          </Box>
                        )}
                      </Box>
                    )}
                  </Box>
                  <Box sx={{ gridColumnStart: { xs: 2, sm: "auto" } }}>
                    <RowActions
                      appointment={a}
                      permits={appointmentPermits(a, ctx)}
                      actions={actions}
                      ask={ask}
                      callBlockedReason={callBlocked}
                    />
                  </Box>
                </Box>
              );
            })}
          </Box>
        )}
      </section>

      {canRead && (
        <section aria-labelledby="arriving-heading">
          <Box
            component="h2"
            id="arriving-heading"
            sx={{
              mb: 1,
              display: "flex",
              alignItems: "baseline",
              gap: 1,
              fontSize: "1.075rem",
              lineHeight: "1.5rem",
              fontWeight: 500,
            }}
          >
            Booked, not arrived yet{" "}
            {toArrive.data && (
              <Box
                component="span"
                sx={{
                  fontVariantNumeric: "tabular-nums",
                  fontSize: "0.95rem",
                  lineHeight: "1.45rem",
                  fontWeight: 500,
                  color: "text.muted",
                }}
              >
                {arriving.length}
              </Box>
            )}
          </Box>
          {toArrive.error && !toArrive.data ? (
            <ErrorNotice error={toArrive.error} onRetry={() => toArrive.refetch()} compact />
          ) : !toArrive.data ? (
            <LoadingBlock label="Loading bookings" sx={{ py: 3 }} />
          ) : arriving.length === 0 ? (
            <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
              Everyone booked for today has arrived or been dealt with.
            </Box>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH>Time</TH>
                  <TH>Patient</TH>
                  <TH>Department</TH>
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
                {[...arriving]
                  .sort((x, y) => Date.parse(x.start_at ?? "") - Date.parse(y.start_at ?? ""))
                  .map((a) => (
                    <TR key={a.id} data-appt-row={a.id}>
                      <TD sx={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                        {formatTime(a.start_at)}
                      </TD>
                      <TD>
                        <PatientCell a={a} />
                      </TD>
                      <TD>{a.department.name}</TD>
                      <TD>
                        <RowActions appointment={a} permits={appointmentPermits(a, ctx)} actions={actions} ask={ask} />
                      </TD>
                    </TR>
                  ))}
              </TBody>
            </Table>
          )}
        </section>
      )}

      <Box
        component="details"
        sx={{
          borderRadius: "12px",
          border: 1,
          borderColor: "divider",
          bgcolor: "background.paper",
          "&[open] .disclosure": { transform: "rotate(180deg)" },
        }}
      >
        <Box
          component="summary"
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1.5,
            px: { xs: 2, sm: 2.5 },
            py: 1.5,
            fontWeight: 500,
            cursor: "pointer",
            listStyle: "none",
            "&::-webkit-details-marker": { display: "none" },
          }}
        >
          <span>
            Done today{" "}
            <Box component="span" sx={{ fontVariantNumeric: "tabular-nums", fontWeight: 500, color: "text.muted" }}>
              {done.length}
            </Box>
          </span>
          <ExpandMoreRounded
            className="disclosure"
            sx={{ fontSize: 18, color: "text.muted", transition: "transform 150ms" }}
            aria-hidden
          />
        </Box>
        {done.length === 0 ? (
          <Box
            component="p"
            sx={{
              borderTop: 1,
              borderColor: "divider",
              px: { xs: 2, sm: 2.5 },
              py: 1.5,
              fontSize: "0.875rem",
              lineHeight: "1.3rem",
              color: "text.secondary",
            }}
          >
            Completed visits and no-shows appear here.
          </Box>
        ) : (
          <Box
            component="ol"
            sx={{
              "& > :not(:last-child)": { borderBottom: 1, borderColor: "divider" },
              borderTop: 1,
              borderColor: "divider",
            }}
          >
            {done.map((a) => (
              <Box
                component="li"
                key={a.id}
                sx={{
                  display: "grid",
                  gridTemplateColumns: { xs: "3rem minmax(0,1fr)", sm: "3rem minmax(0,1fr) auto" },
                  alignItems: "center",
                  columnGap: 2,
                  rowGap: 0.5,
                  px: { xs: 2, sm: 2.5 },
                  py: 1.25,
                }}
              >
                <Box
                  component="span"
                  sx={{
                    fontSize: "1.35rem",
                    lineHeight: "1.8rem",
                    fontWeight: 700,
                    fontVariantNumeric: "tabular-nums",
                    color: "text.muted",
                  }}
                >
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
                    Queue number{" "}
                  </Box>
                  {a.queue_number ?? "–"}
                </Box>
                <Box
                  component={Link}
                  href={`/appointments/${a.id}`}
                  sx={{ minWidth: "0px", overflowWrap: "break-word", "&:hover": { textDecoration: "underline" } }}
                >
                  {a.patient.full_name}
                </Box>
                <Box component="span" sx={{ gridColumnStart: { xs: 2, sm: "auto" } }}>
                  <AppointmentStatusMark status={a.status} />
                </Box>
              </Box>
            ))}
          </Box>
        )}
      </Box>

      {dialogs}
    </Box>
  );
}
