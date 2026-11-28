"use client";

import Link from "next/link";
import { FileText } from "lucide-react";
import type { Appointment } from "@/api/types";
import { Button, ButtonLink, Ident } from "@/components/ui";
import { formatTime } from "@/lib/time";
import type { AppointmentActions } from "@/features/appointments/useAppointmentAction";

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
  return (
    <section aria-labelledby="now-heading" className="rounded-lg border border-rule bg-surface px-4 py-5 sm:px-6">
      <h2 id="now-heading" tabIndex={-1} className="text-sm font-semibold text-ink-2">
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
            <p className="text-xl font-semibold">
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
