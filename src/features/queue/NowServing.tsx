"use client";

import { FileText } from "lucide-react";
import type { Appointment } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Button, ButtonLink, PatientIdentity } from "@/components/ui";
import { formatTime } from "@/lib/time";
import { useAppointment } from "@/features/appointments/api";
import type { AppointmentActions } from "@/features/appointments/useAppointmentAction";

/**
 * When the patient with the doctor was called in. Queue entries don't carry it; the
 * appointment's trail does, so this reads that one appointment (not polled). Without
 * appointments:read (a doctor viewing their own queue may lack it) it isn't shown.
 */
function useCalledAt(appointmentId: string | undefined): string | null {
  const { can } = useAuth();
  const detail = useAppointment(can("appointments:read") ? appointmentId : null);
  const called = detail.data?.events.filter((e) => e.event === "called").at(-1);
  return called?.at ?? null;
}

/** The patient with the doctor now: the board's one bold element, with the marker. */
export function NowServing({
  current,
  mode,
  waitingCount,
  canComplete,
  canOpenConsultation,
  actions,
  onComplete,
}: {
  current: Appointment | null;
  mode: "desk" | "doctor";
  waitingCount: number;
  canComplete: boolean;
  canOpenConsultation: boolean;
  actions: AppointmentActions;
  onComplete: (a: Appointment, from: HTMLElement) => void;
}) {
  const calledAt = useCalledAt(current?.id);
  return (
    <section aria-labelledby="now-heading" className="rounded-lg border border-rule bg-surface px-4 py-5 sm:px-6">
      <h2 id="now-heading" tabIndex={-1} className="text-lg font-semibold text-ink">
        With the doctor now
      </h2>
      {current ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-4">
          {/* Keyed by appointment so the highlighter sweeps once per newly called patient. */}
          <p
            key={current.id}
            className="marker-sweep inline-block rounded-sm px-3 py-1.5 text-numeral-now font-extrabold tabular-nums text-ink sm:text-numeral-now-lg"
          >
            <span className="sr-only">Queue number </span>
            {current.queue_number ?? "–"}
          </p>
          <div className="min-w-0 flex-1 basis-48">
            <PatientIdentity patient={current.patient} size="lg" href={`/appointments/${current.id}`} copy={false} />
            {calledAt && <p className="tabular text-sm text-ink-2">Called in at {formatTime(calledAt)}</p>}
            {current.reason_for_visit && mode === "doctor" && (
              <p className="mt-1 text-sm text-ink-2">{current.reason_for_visit}</p>
            )}
          </div>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            {mode === "doctor" && canOpenConsultation && (
              <ButtonLink
                href={`/appointments/${current.id}/consultation`}
                variant="primary"
                data-row-action=""
                icon={<FileText className="size-4" aria-hidden />}
              >
                Open consultation
              </ButtonLink>
            )}
            {canComplete && (
              <Button
                disabled={actions.isBusy(current.id)}
                loading={actions.isBusy(current.id, "complete")}
                onClick={(e) => onComplete(current, e.currentTarget)}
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
