"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, FileText, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { Appointment, Queue } from "@/api/types";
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
import { invalidateFrontDesk, useAppointments } from "@/features/appointments/api";
import {
  apiErrorToast,
  appointmentPermits,
  CancelAppointmentDialog,
  PatientCell,
  RowActions,
  useAppointmentAction,
  type ActionContext,
} from "@/features/appointments/actions";
import { useQueue } from "./api";

const TO_ARRIVE_POLL_MS = 45_000;

type Mode = "desk" | "doctor";

/** "12 min", "1 h 05 min" since an instant. */
function waitedSince(iso: string | null | undefined, now: Date): string | null {
  if (!iso) return null;
  const minutes = Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "under a minute";
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  return `${h} h ${String(minutes % 60).padStart(2, "0")} min`;
}

function byNumber(a: Appointment, b: Appointment) {
  return (a.queue_number ?? Number.MAX_SAFE_INTEGER) - (b.queue_number ?? Number.MAX_SAFE_INTEGER);
}

/**
 * Polite announcements for screen reader users when the queue changes under them:
 * who was called in, who joined. Written straight into the live region.
 */
function useQueueAnnouncer(data: Queue | undefined) {
  const liveRef = useRef<HTMLDivElement>(null);
  const prev = useRef<Queue | null>(null);
  useEffect(() => {
    if (!data) return;
    const before = prev.current;
    prev.current = data;
    if (!before || before.doctor.id !== data.doctor.id || before.date !== data.date) return;
    const parts: string[] = [];
    const cur = data.in_consultation;
    if (cur && cur.id !== before.in_consultation?.id) {
      parts.push(`Queue number ${cur.queue_number}, ${cur.patient.full_name}, is now with the doctor.`);
    } else if (!cur && before.in_consultation) {
      parts.push("Nobody is with the doctor now.");
    }
    const had = new Set(before.waiting.map((w) => w.id));
    const joined = data.waiting.filter((w) => !had.has(w.id)).sort(byNumber);
    if (joined.length === 1) parts.push(`Queue number ${joined[0].queue_number} joined the queue.`);
    else if (joined.length > 1) parts.push(`${joined.length} patients joined the queue.`);
    if (parts.length && liveRef.current) {
      parts.push(`${data.waiting.length} waiting.`);
      liveRef.current.textContent = parts.join(" ");
    }
  }, [data]);
  return liveRef;
}

export function QueueBoard({ doctorId, mode }: { doctorId: string; mode: Mode }) {
  const qc = useQueryClient();
  const { can, canAny, doctorId: myDoctorId } = useAuth();
  const queue = useQueue(doctorId);
  const today = useHospitalToday(queue.data?.date);
  const now = useNow(30_000);
  const canManage = can("appointments:manage");
  const canRead = can("appointments:read");
  const canQueue = canManage || myDoctorId === doctorId;
  const ctx: ActionContext = { today, now, canManage, doctorId: myDoctorId };

  const actions = useAppointmentAction();
  const [cancelling, setCancelling] = useState<Appointment | null>(null);
  const [nextBusy, setNextBusy] = useState(false);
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

  const callNext = async () => {
    setNextBusy(true);
    try {
      const a = await api.post<Appointment>(`/doctors/${doctorId}/queue/next`);
      toast.success(
        a.queue_number != null ? `Called in number ${a.queue_number}, ${a.patient.full_name}` : `Called in ${a.patient.full_name}`,
      );
    } catch (err) {
      if (isApiError(err) && err.status === 404) toast(err.detail);
      else apiErrorToast(err);
    } finally {
      setNextBusy(false);
      // After every queue action, and after any 409, refetch (guide 3.4).
      void invalidateFrontDesk(qc);
    }
  };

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
                loading={nextBusy}
                onClick={callNext}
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
      />

      <section aria-labelledby="waiting-heading">
        <h2 id="waiting-heading" className="mb-2 flex items-baseline gap-2 text-lg font-bold">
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
                      onCancel={setCancelling}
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
          <h2 id="arriving-heading" className="mb-2 flex items-baseline gap-2 text-lg font-bold">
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
                    <TR key={a.id}>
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
                          onCancel={setCancelling}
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

      <CancelAppointmentDialog appointment={cancelling} onClose={() => setCancelling(null)} run={actions.run} />
    </div>
  );
}

function NowServing({
  current,
  mode,
  waitingCount,
  canComplete,
  canOpenConsultation,
  actions,
}: {
  current: Appointment | null;
  mode: Mode;
  waitingCount: number;
  canComplete: boolean;
  canOpenConsultation: boolean;
  actions: ReturnType<typeof useAppointmentAction>;
}) {
  return (
    <section aria-labelledby="now-heading" className="rounded-lg border border-rule bg-surface px-4 py-5 sm:px-6">
      <h2 id="now-heading" className="text-sm font-semibold text-ink-2">
        With the doctor now
      </h2>
      {current ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-4">
          {/* Keyed by appointment so the highlighter sweeps once per newly called patient. */}
          <p
            key={current.id}
            className="marker-sweep inline-block rounded-sm px-3 py-1.5 text-6xl font-extrabold leading-none tabular-nums text-ink sm:text-7xl"
          >
            <span className="sr-only">Queue number </span>
            {current.queue_number ?? "–"}
          </p>
          <div className="min-w-0 flex-1 basis-48">
            <p className="text-xl font-bold">
              <Link href={`/appointments/${current.id}`} className="hover:underline">
                {current.patient.full_name}
              </Link>
            </p>
            <p className="text-sm text-ink-2">
              <Ident>{current.patient.patient_number}</Ident>
              {current.called_at && <span className="tabular">, called in at {formatTime(current.called_at)}</span>}
            </p>
            {current.reason_for_visit && mode === "doctor" && (
              <p className="mt-1 text-sm text-ink-2">{current.reason_for_visit}</p>
            )}
          </div>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            {mode === "doctor" && canOpenConsultation && (
              <ButtonLink
                href={`/appointments/${current.id}/consultation`}
                variant="primary"
                icon={<FileText className="size-4" aria-hidden />}
              >
                Open consultation
              </ButtonLink>
            )}
            {canComplete && (
              <Button
                disabled={actions.isBusy(current.id)}
                loading={actions.isBusy(current.id, "complete")}
                onClick={() => actions.fire(current, "complete")}
              >
                Complete visit
              </Button>
            )}
          </div>
        </div>
      ) : (
        <p className="mt-2 text-ink-2">
          Nobody is with the doctor.
          {waitingCount > 0 ? " Call the next patient when ready." : ""}
        </p>
      )}
    </section>
  );
}
