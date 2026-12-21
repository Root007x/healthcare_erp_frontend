"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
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
  StatusMark,
  TextLink,
  WithReason,
} from "@/components/ui";
import { useHospitalToday } from "@/lib/hooks";
import { appointmentEventLabel, sexLabel } from "@/lib/labels";
import { ageText, formatDateTime, formatTime } from "@/lib/time";
import { usePatient } from "@/features/patients/api";
import { ReferralDialog } from "@/features/referrals/shared";
import { useAppointment } from "./api";
import { useAppointmentDialogs, useCompleteVisit } from "./actions";
import { appointmentPermits, useActionContext, type Permits } from "./permits";
import { useAppointmentAction } from "./useAppointmentAction";
import Box from "@mui/material/Box";
import DescriptionRounded from "@mui/icons-material/DescriptionRounded";
import PersonRounded from "@mui/icons-material/PersonRounded";
import ScheduleRounded from "@mui/icons-material/ScheduleRounded";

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
  const { can } = useAuth();
  const [reading, setReading] = useState<string | null>(null);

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
            {a.urgent && <StatusMark tone="alert">Urgent</StatusMark>}
          </>
        }
        actions={<HeaderLinks a={a} />}
      />

      {error && <ErrorNotice error={error} onRetry={() => refetch()} compact sx={{ mb: 2 }} />}
      {staleConsultation && (
        <Notice tone="caution" title="This visit was never completed" sx={{ mb: 2 }}>
          The patient is still recorded as with the doctor from <DayText day={a.queue_date} />. The hourly job
          doesn&apos;t close these. Complete the visit so the record and the doctor&apos;s account are free.
        </Notice>
      )}

      <ActionBar a={a} permits={permits} />

      <Box
        sx={{
          mt: 2.5,
          display: "grid",
          gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0,3fr) minmax(0,2fr)" },
          gap: 2.5,
        }}
      >
        <Section title="Visit">
          <KeyValues
            items={[
              { label: "Day", value: <DayText day={a.queue_date} long /> },
              {
                label: "Time",
                value: a.start_at ? (
                  <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
                    {formatTime(a.start_at)}
                    {a.end_at && ` to ${formatTime(a.end_at)}`}
                  </Box>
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
                    <Box
                      component="span"
                      sx={{
                        fontVariantNumeric: "tabular-nums",
                        fontSize: "1.35rem",
                        lineHeight: "1.8rem",
                        fontWeight: 700,
                      }}
                    >
                      {a.queue_number}
                    </Box>
                  ) : (
                    <Box component="span" sx={{ color: "text.muted" }}>
                      Given at check-in
                    </Box>
                  ),
              },
              { label: "Booked", value: <DateTimeText iso={a.created_at} /> },
              { label: "Reason for visit", value: a.reason_for_visit, wide: true },
              ...(a.follow_up_of
                ? [
                    {
                      label: "Booked as",
                      value: can("consultations:read") ? (
                        <TextLink href={`/consultations/${a.follow_up_of}`}>The follow-up of an earlier consultation</TextLink>
                      ) : (
                        "The follow-up of an earlier consultation"
                      ),
                    },
                  ]
                : []),
              ...(a.referral_id
                ? [
                    {
                      label: a.follow_up_of ? "And for" : "Booked for",
                      value: can("consultations:read") ? (
                        <Button variant="ghost" size="sm" onClick={() => setReading(a.referral_id)} sx={{ ml: -1 }}>
                          A referral (read it)
                        </Button>
                      ) : (
                        "A referral"
                      ),
                    },
                  ]
                : []),
              ...(a.stepped_out_at
                ? [{ label: "Wasn't there when called", value: <DateTimeText iso={a.stepped_out_at} /> }]
                : []),
              ...(a.cancel_reason ? [{ label: "Reason for cancelling", value: a.cancel_reason, wide: true }] : []),
            ]}
          />
        </Section>

        <Section title="Trail" description="Oldest first.">
          <Trail events={a.events} />
        </Section>
      </Box>
      <ReferralDialog id={reading} onClose={() => setReading(null)} />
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
  return (
    <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
      {facts.join(" · ")}
    </Box>
  );
}

function HeaderLinks({ a }: { a: Appointment }) {
  const { can, canAny, doctorId } = useAuth();
  const showConsultation =
    (a.status === "in_consultation" || a.status === "completed") && canAny("consultations:read", "consultations:write");
  const writesIt = doctorId === a.doctor.id && can("consultations:write");
  return (
    <>
      {can("patients:read") && (
        <ButtonLink href={`/patients/${a.patient.id}`} icon={<PersonRounded sx={{ fontSize: 16 }} aria-hidden />}>
          Patient chart
        </ButtonLink>
      )}
      {showConsultation && (
        <ButtonLink
          href={`/appointments/${a.id}/consultation`}
          variant={writesIt && a.status === "in_consultation" ? "primary" : "secondary"}
          icon={<DescriptionRounded sx={{ fontSize: 16 }} aria-hidden />}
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
  const consultationIsPrimary =
    a.status === "in_consultation" && doctorId === a.doctor.id && can("consultations:write");
  const any =
    p.checkIn.show ||
    p.call.show ||
    p.complete.show ||
    p.reschedule.show ||
    p.noShow.show ||
    p.cancel.show ||
    p.priority.show ||
    p.backToWaiting.show;
  if (!any) return null;

  return (
    <Box
      sx={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 1,
        borderTop: 1,
        borderBottom: 1,
        borderColor: "divider",
        py: 1.5,
      }}
    >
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
      {p.backToWaiting.show && (
        <Button
          disabled={busy}
          loading={actions.isBusy(a.id, "back-to-waiting")}
          onClick={(e) => actions.fire(a, "back-to-waiting", e.currentTarget)}
        >
          Not here: back to waiting
        </Button>
      )}
      {p.priority.show && (
        <Button
          disabled={busy}
          loading={actions.isBusy(a.id, "priority")}
          onClick={() => void actions.setUrgent(a, !a.urgent || !!a.stepped_out_at)}
        >
          {!a.urgent ? "Mark urgent" : a.stepped_out_at ? "Back now: call in first" : "Back to normal order"}
        </Button>
      )}
      {p.reschedule.show &&
        (p.reschedule.reason ? (
          <WithReason reason={p.reschedule.reason}>
            <Button disabled icon={<ScheduleRounded sx={{ fontSize: 16 }} aria-hidden />}>
              Reschedule
            </Button>
          </WithReason>
        ) : (
          <ButtonLink
            href={`/appointments/new?reschedule=${a.id}`}
            icon={<ScheduleRounded sx={{ fontSize: 16 }} aria-hidden />}
          >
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
    </Box>
  );
}

function Trail({ events }: { events: AppointmentEvent[] }) {
  if (events.length === 0)
    return (
      <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
        Nothing recorded yet.
      </Box>
    );
  const sorted = [...events].sort((x, y) => Date.parse(x.at) - Date.parse(y.at));
  return (
    <Box component="ol" sx={{ "& > :not(:last-child)": { borderBottom: 1, borderColor: "divider" } }}>
      {sorted.map((e, i) => (
        <Box
          component="li"
          key={`${e.event}-${e.at}-${i}`}
          sx={{ py: 1.25, "&:first-of-type": { pt: 0 }, "&:last-of-type": { pb: 0 } }}
        >
          <Box
            sx={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "baseline",
              justifyContent: "space-between",
              columnGap: 1.5,
            }}
          >
            <Box component="span" sx={{ fontWeight: 500 }}>
              {appointmentEventLabel[e.event] ?? e.event}
            </Box>
            <DateTimeText iso={e.at} />
          </Box>
          <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
            By <Person person={e.actor} />
          </Box>
          {e.event === "rescheduled" && (e.from_start_at || e.to_start_at) && (
            <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
              {e.from_start_at && <>From {formatDateTime(e.from_start_at)}</>}
              {e.from_start_at && e.to_start_at && " "}
              {e.to_start_at && (
                <>
                  {e.from_start_at ? "to" : "To"} {formatDateTime(e.to_start_at)}
                </>
              )}
            </Box>
          )}
          {e.note && (
            <Box component="p" sx={{ mt: 0.25, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.primary" }}>
              {e.note}
            </Box>
          )}
        </Box>
      ))}
    </Box>
  );
}
