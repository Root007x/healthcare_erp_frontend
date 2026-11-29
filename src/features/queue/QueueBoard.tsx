"use client";

import Link from "next/link";
import { ChevronDown, UserPlus } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import {
  AppointmentStatusMark,
  Button,
  ButtonLink,
  DayText,
  ErrorNotice,
  Ident,
  LoadingBlock,
  Notice,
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
import { byNumber, waitedSince } from "./order";
import { useQueueAnnouncer } from "./useQueueAnnouncer";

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
  const waiting = [...q.waiting].sort(byNumber);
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
    <div className="space-y-6">
      <div ref={liveRef} aria-live="polite" aria-atomic="true" className="sr-only" />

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
          <ul className="mt-2 space-y-1.5">
            {earlier.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Link href={`/appointments/${a.id}`} className="font-semibold text-ink hover:underline">
                  {a.patient.full_name}
                </Link>
                <span className="text-sm">
                  <DayText day={a.queue_date} />
                  {a.queue_number != null && <span className="tabular">, number {a.queue_number}</span>}
                </span>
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
              </li>
            ))}
          </ul>
        </Notice>
      )}

      {queue.error && <ErrorNotice error={queue.error} onRetry={() => queue.refetch()} compact />}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-ink">
            <DayText day={q.date} long />
          </p>
          <p className="tabular text-sm text-ink-2">{counts.join(", ")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {mode === "desk" && canManage && (
            <ButtonLink
              href={`/appointments/new?mode=walk-in&doctor=${doctorId}`}
              icon={<UserPlus className="size-4" aria-hidden />}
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
        </div>
      </div>

      <NowServing
        current={current}
        mode={mode}
        waitingCount={waiting.length}
        canComplete={current ? appointmentPermits(current, ctx).complete.show : false}
        canOpenConsultation={canAny("consultations:read", "consultations:write")}
        actions={actions}
        // One step, as before the extraction: no confirmation, focus stays put.
        onComplete={(a) => actions.fire(a, "complete")}
      />

      <section aria-labelledby="waiting-heading">
        <h2 id="waiting-heading" className="mb-2 flex items-baseline gap-2 text-lg font-semibold">
          Waiting <span className="tabular text-base font-semibold text-ink-3">{waiting.length}</span>
        </h2>
        {waiting.length === 0 ? (
          <p className="rounded-lg border border-dashed border-rule-strong px-4 py-5 text-sm text-ink-2">
            Nobody is waiting. Checked-in patients and walk-ins appear here in queue order.
          </p>
        ) : (
          <ol className="divide-y divide-rule rounded-lg border border-rule bg-surface">
            {waiting.map((a, i) => {
              const waited = waitedSince(a.checked_in_at, now);
              return (
                <li
                  key={a.id}
                  data-appt-row={a.id}
                  className="grid grid-cols-[3.75rem_minmax(0,1fr)] items-center gap-x-4 gap-y-2 px-4 py-3 sm:grid-cols-[5.5rem_minmax(0,1fr)_auto] sm:px-5"
                >
                  <span className="text-4xl font-extrabold leading-none tabular-nums text-ink sm:text-5xl">
                    <span className="sr-only">Queue number </span>
                    {a.queue_number ?? "–"}
                  </span>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-baseline gap-x-2">
                      <Link href={`/appointments/${a.id}`} className="font-semibold hover:underline">
                        {a.patient.full_name}
                      </Link>
                      {i === 0 && <span className="text-xs text-ink-3">Next</span>}
                    </p>
                    <p className="text-sm text-ink-2">
                      <Ident>{a.patient.patient_number}</Ident>
                      <span className="tabular">
                        {", "}
                        {a.kind === "walk_in" || !a.start_at ? "walk-in" : `booked for ${formatTime(a.start_at)}`}
                      </span>
                    </p>
                    {waited && <p className="tabular text-sm text-caution">Waiting {waited}</p>}
                  </div>
                  <div className="col-start-2 sm:col-start-auto">
                    <RowActions
                      appointment={a}
                      permits={appointmentPermits(a, ctx)}
                      actions={actions}
                      ask={ask}
                      callBlockedReason={callBlocked}
                    />
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {canRead && (
        <section aria-labelledby="arriving-heading">
          <h2 id="arriving-heading" className="mb-2 flex items-baseline gap-2 text-lg font-semibold">
            Booked, not arrived yet{" "}
            {toArrive.data && <span className="tabular text-base font-semibold text-ink-3">{arriving.length}</span>}
          </h2>
          {toArrive.error && !toArrive.data ? (
            <ErrorNotice error={toArrive.error} onRetry={() => toArrive.refetch()} compact />
          ) : !toArrive.data ? (
            <LoadingBlock label="Loading bookings" className="py-6" />
          ) : arriving.length === 0 ? (
            <p className="text-sm text-ink-2">Everyone booked for today has arrived or been dealt with.</p>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH>Time</TH>
                  <TH>Patient</TH>
                  <TH>Department</TH>
                  <TH>
                    <span className="sr-only">Actions</span>
                  </TH>
                </tr>
              </THead>
              <TBody>
                {[...arriving]
                  .sort((x, y) => Date.parse(x.start_at ?? "") - Date.parse(y.start_at ?? ""))
                  .map((a) => (
                    <TR key={a.id} data-appt-row={a.id}>
                      <TD className="tabular whitespace-nowrap">{formatTime(a.start_at)}</TD>
                      <TD>
                        <PatientCell a={a} />
                      </TD>
                      <TD>{a.department.name}</TD>
                      <TD>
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
          )}
        </section>
      )}

      <details className="group rounded-lg border border-rule bg-surface">
        <summary className="flex items-center justify-between gap-3 px-4 py-3 font-semibold sm:px-5 [&::-webkit-details-marker]:hidden">
          <span>
            Done today <span className="tabular font-semibold text-ink-3">{done.length}</span>
          </span>
          <ChevronDown className="size-4 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        {done.length === 0 ? (
          <p className="border-t border-rule px-4 py-3 text-sm text-ink-2 sm:px-5">Completed visits and no-shows appear here.</p>
        ) : (
          <ol className="divide-y divide-rule border-t border-rule">
            {done.map((a) => (
              <li
                key={a.id}
                className="grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-x-4 gap-y-1 px-4 py-2.5 sm:grid-cols-[3rem_minmax(0,1fr)_auto_auto] sm:px-5"
              >
                <span className="text-xl font-bold tabular-nums text-ink-3">
                  <span className="sr-only">Queue number </span>
                  {a.queue_number ?? "–"}
                </span>
                <Link href={`/appointments/${a.id}`} className="min-w-0 truncate hover:underline">
                  {a.patient.full_name}
                </Link>
                <span className="col-start-2 sm:col-start-auto">
                  <AppointmentStatusMark status={a.status} />
                </span>
                <span className="col-start-2 tabular text-sm text-ink-3 sm:col-start-auto">
                  {a.completed_at ? formatTime(a.completed_at) : ""}
                </span>
              </li>
            ))}
          </ol>
        )}
      </details>

      {dialogs}
    </div>
  );
}

