"use client";

import { useParams } from "next/navigation";
import { CalendarClock, FileText, UserRound } from "lucide-react";
import type { Appointment, AppointmentEvent } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  AppointmentStatusMark,
  Button,
  ButtonLink,
  DateTimeText,
  DayText,
  ErrorNotice,
  Ident,
  KeyValues,
  LoadingBlock,
  Notice,
  PageHeader,
  Person,
  Section,
  WithReason,
} from "@/components/ui";
import { useHospitalToday } from "@/lib/hooks";
import { appointmentEventLabel, sexLabel } from "@/lib/labels";
import { ageText, formatDateTime, formatTime } from "@/lib/time";
import { usePatient } from "@/features/patients/api";
import { useAppointment } from "./api";
import { useAppointmentDialogs, useCompleteVisit } from "./actions";
import { appointmentPermits, useActionContext, type Permits } from "./permits";
import { useAppointmentAction } from "./useAppointmentAction";

export function AppointmentDetailPage() {
  return (
    <Guard all={["appointments:read"]}>
      <Detail />
    </Guard>
  );
}

function Detail() {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const { data: a, error, refetch } = useAppointment(appointmentId);
  const ctx = useActionContext();

  if (error && !a) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!a) return <LoadingBlock label="Opening the appointment" />;

  const permits = appointmentPermits(a, ctx);
  const staleConsultation = a.status === "in_consultation" && a.queue_date < ctx.today;

  return (
    <>
      <PageHeader
        title={a.patient.full_name}
        back={{ href: `/appointments?date=${a.queue_date}`, label: "Appointments" }}
        meta={
          <>
            <Ident copy>{a.patient.patient_number}</Ident>
            <PatientFacts patientId={a.patient.id} />
            <AppointmentStatusMark status={a.status} />
            {a.kind === "walk_in" && <span>Walk-in</span>}
          </>
        }
        actions={<HeaderLinks a={a} />}
      />

      {error && <ErrorNotice error={error} onRetry={() => refetch()} compact className="mb-4" />}
      {staleConsultation && (
        <Notice tone="caution" title="This visit was never completed" className="mb-4">
          The patient is still recorded as with the doctor from <DayText day={a.queue_date} />. The hourly job doesn&apos;t
          close these. Complete the visit so the record and the doctor&apos;s account are free.
        </Notice>
      )}

      <ActionBar a={a} permits={permits} />

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Section title="Visit">
          <KeyValues
            items={[
              { label: "Day", value: <DayText day={a.queue_date} long /> },
              {
                label: "Time",
                value: a.start_at ? (
                  <span className="tabular">
                    {formatTime(a.start_at)}
                    {a.end_at && ` to ${formatTime(a.end_at)}`}
                  </span>
                ) : (
                  "Walk-in, no fixed time"
                ),
              },
              { label: "Doctor", value: a.doctor.full_name },
              { label: "Department", value: a.department.name },
              {
                label: "Queue number",
                value:
                  a.queue_number != null ? (
                    <span className="tabular text-xl font-bold">{a.queue_number}</span>
                  ) : (
                    <span className="text-ink-3">Given at check-in</span>
                  ),
              },
              { label: "Booked", value: <DateTimeText iso={a.created_at} /> },
              { label: "Reason for visit", value: a.reason_for_visit, wide: true },
              ...(a.cancellation_reason
                ? [{ label: "Reason for cancelling", value: a.cancellation_reason, wide: true }]
                : []),
            ]}
          />
        </Section>

        <Section title="Trail" description="Oldest first.">
          <Trail events={a.events ?? []} />
        </Section>
      </div>
    </>
  );
}

/** Sex, age and phone beside the number, so the person at the desk can tell who it is. */
function PatientFacts({ patientId }: { patientId: string }) {
  const { can } = useAuth();
  const today = useHospitalToday();
  const { data: p } = usePatient(patientId, { enabled: can("patients:read") });
  if (!p) return null;
  const facts = [p.sex !== "unknown" ? sexLabel[p.sex] : null, ageText(p, today), p.phone].filter(Boolean);
  if (facts.length === 0) return null;
  return <span className="tabular">{facts.join(" · ")}</span>;
}

function HeaderLinks({ a }: { a: Appointment }) {
  const { can, canAny, doctorId } = useAuth();
  const showConsultation =
    (a.status === "in_consultation" || a.status === "completed") && canAny("consultations:read", "consultations:write");
  const writesIt = doctorId === a.doctor.id && can("consultations:write");
  return (
    <>
      {can("patients:read") && (
        <ButtonLink href={`/patients/${a.patient.id}`} icon={<UserRound className="size-4" aria-hidden />}>
          Patient chart
        </ButtonLink>
      )}
      {showConsultation && (
        <ButtonLink
          href={`/appointments/${a.id}/consultation`}
          variant={writesIt && a.status === "in_consultation" ? "primary" : "secondary"}
          icon={<FileText className="size-4" aria-hidden />}
        >
          {writesIt ? "Open consultation" : "View consultation"}
        </ButtonLink>
      )}
    </>
  );
}

function ActionBar({ a, permits: p }: { a: Appointment; permits: Permits }) {
  const { can, doctorId } = useAuth();
  const actions = useAppointmentAction();
  const { ask, dialogs } = useAppointmentDialogs(actions);
  const complete = useCompleteVisit(actions, ask);
  const busy = actions.isBusy(a.id);
  // "Open consultation" is the treating doctor's main action; completing comes after it.
  const consultationIsPrimary = a.status === "in_consultation" && doctorId === a.doctor.id && can("consultations:write");
  const any = p.checkIn.show || p.call.show || p.complete.show || p.reschedule.show || p.noShow.show || p.cancel.show;
  if (!any) return null;

  return (
    <div className="flex flex-wrap items-center gap-2 border-y border-rule py-3">
      {p.checkIn.show && (
        <WithReason reason={p.checkIn.reason}>
          <Button
            variant="primary"
            disabled={!!p.checkIn.reason || busy}
            loading={actions.isBusy(a.id, "check-in")}
            onClick={(e) => actions.fire(a, "check-in", e.currentTarget)}
          >
            Check in
          </Button>
        </WithReason>
      )}
      {p.call.show && (
        <WithReason reason={p.call.reason}>
          <Button
            variant="primary"
            disabled={!!p.call.reason || busy}
            loading={actions.isBusy(a.id, "call")}
            onClick={(e) => actions.fire(a, "call", e.currentTarget)}
          >
            Call in
          </Button>
        </WithReason>
      )}
      {p.complete.show && (
        <Button
          variant={consultationIsPrimary ? "secondary" : "primary"}
          disabled={busy}
          loading={actions.isBusy(a.id, "complete")}
          onClick={(e) => complete(a, e.currentTarget)}
        >
          Complete visit
        </Button>
      )}
      {p.reschedule.show &&
        (p.reschedule.reason ? (
          <WithReason reason={p.reschedule.reason}>
            <Button disabled icon={<CalendarClock className="size-4" aria-hidden />}>
              Reschedule
            </Button>
          </WithReason>
        ) : (
          <ButtonLink href={`/appointments/new?reschedule=${a.id}`} icon={<CalendarClock className="size-4" aria-hidden />}>
            Reschedule
          </ButtonLink>
        ))}
      {p.noShow.show && (
        <WithReason reason={p.noShow.reason}>
          <Button
            disabled={!!p.noShow.reason || busy}
            loading={actions.isBusy(a.id, "no-show")}
            onClick={(e) => ask("no-show", a, e.currentTarget)}
          >
            Mark as no-show
          </Button>
        </WithReason>
      )}
      {p.cancel.show && (
        <Button variant="quiet-danger" disabled={busy} onClick={(e) => ask("cancel", a, e.currentTarget)}>
          Cancel appointment
        </Button>
      )}
      {dialogs}
    </div>
  );
}

function Trail({ events }: { events: AppointmentEvent[] }) {
  if (events.length === 0) return <p className="text-sm text-ink-3">Nothing recorded yet.</p>;
  const sorted = [...events].sort((x, y) => Date.parse(x.at) - Date.parse(y.at));
  return (
    <ol className="divide-y divide-rule">
      {sorted.map((e, i) => (
        <li key={e.id ?? `${e.type}-${e.at}-${i}`} className="py-2.5 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="font-semibold">{appointmentEventLabel[e.type] ?? e.type}</span>
            <DateTimeText iso={e.at} />
          </div>
          <p className="text-sm text-ink-2">
            By <Person person={e.actor} />
          </p>
          {e.type === "rescheduled" && (e.from_start_at || e.to_start_at) && (
            <p className="text-sm text-ink-2">
              {e.from_start_at && <>From {formatDateTime(e.from_start_at)}</>}
              {e.from_start_at && e.to_start_at && " "}
              {e.to_start_at && <>{e.from_start_at ? "to" : "To"} {formatDateTime(e.to_start_at)}</>}
            </p>
          )}
          {e.note && <p className="mt-0.5 text-sm text-ink">{e.note}</p>}
        </li>
      ))}
    </ol>
  );
}
