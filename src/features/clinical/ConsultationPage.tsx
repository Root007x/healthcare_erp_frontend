"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import type { AppointmentStatus, Consultation, ConsultationVersion } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  AppointmentStatusMark,
  DateTimeText,
  DayText,
  Dialog,
  EmptyState,
  ErrorNotice,
  Ident,
  LoadingBlock,
  PageHeader,
  Person,
  Section,
  TextLink,
} from "@/components/ui";
import { useHospitalToday } from "@/lib/hooks";
import { sexLabel } from "@/lib/labels";
import { ageText } from "@/lib/time";
import { usePatient } from "@/features/patients/api";
import { AllergyBanner, AllergyLine } from "./AllergyBanner";
import { isForbidden, useClinicalAppointment, useConsultation, useConsultationByAppointment } from "./api";
import { ConsultationEditor } from "./ConsultationEditor";
import { ConsultationNotes } from "./ConsultationNotes";
import { ConsultationPrescriptions } from "./ConsultationPrescriptions";
import { ConsultationSnapshot, ConsultationStatusMark } from "./shared";

export function ConsultationPage() {
  return (
    <Guard all={["consultations:read"]}>
      <ConsultationScreen />
    </Guard>
  );
}

const openBlocked: Partial<Record<AppointmentStatus, string>> = {
  scheduled: "Call the patient in from your queue before opening the consultation.",
  checked_in: "Call the patient in from your queue before opening the consultation.",
  cancelled: "This appointment was cancelled, so no consultation can be opened.",
  no_show: "This appointment was marked as a no-show, so no consultation can be opened.",
};

function ConsultationScreen() {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const { user, can, doctorId } = useAuth();
  const today = useHospitalToday();
  const appt = useClinicalAppointment(appointmentId);
  const byAppt = useConsultationByAppointment(appointmentId);
  const detail = useConsultation(byAppt.data?.id, byAppt.data);
  // Sex and age come from the patient record, when this account may read it.
  const patientId = appt.data?.patient.id ?? byAppt.data?.patient.id;
  const patientRecord = usePatient(can("patients:read") ? patientId : undefined);

  if (byAppt.error) return <ErrorNotice error={byAppt.error} onRetry={() => byAppt.refetch()} />;
  const waitingForAppointment = can("appointments:read") && appt.isPending && !appt.error;
  if (byAppt.isPending || waitingForAppointment) return <LoadingBlock label="Opening the consultation" />;

  const appointment = appt.data;
  const consultation: Consultation | null = detail.data ?? byAppt.data ?? null;
  const versions = consultation ? (detail.data?.versions ?? byAppt.data?.versions) : undefined;
  const patient = appointment?.patient ?? consultation?.patient;
  const doctor = appointment?.doctor ?? consultation?.doctor;

  // Who may write (guide 3.5, 5.3): the appointment's own doctor, with the permission,
  // and after opening only the account that opened it (versions[0].recorded_by).
  const canWrite = can("consultations:write");
  const isTheDoctor = !!doctorId && !!doctor && doctor.id === doctorId;
  const author = versions?.[0]?.recorded_by ?? null;
  const isAuthor = !consultation || (!!author && !!user && author.id === user.id);
  const ready = consultation ? !!versions : !!appointment;
  const editable = canWrite && isTheDoctor && isAuthor && ready;

  // Accounts that can never write consultations (nurses) aren't told so on every visit.
  let readOnlyReason: string | null = null;
  if (!editable && canWrite) {
    if (!doctorId)
      readOnlyReason =
        "Read only: only the appointment's doctor writes the consultation, and your account isn't linked to an active doctor record.";
    else if (!doctor) readOnlyReason = "Read only: the appointment couldn't be loaded, so it isn't clear whose it is.";
    else if (!isTheDoctor)
      readOnlyReason = `Read only: this is ${doctor.full_name}'s appointment, and only their account writes its consultation.`;
    else if (consultation && author && !isAuthor)
      readOnlyReason = `Read only: only ${author.full_name || author.email || "the account that opened it"}, who opened this consultation, can change it.`;
  }

  const canPrescribe = editable && !!consultation && can("prescriptions:write") && can("medicines:read");
  const full = patientRecord.data && patient && patientRecord.data.id === patient.id ? patientRecord.data : null;
  const identity = patient ? { ...patient, ...(full ?? {}) } : null;
  const sex = full && full.sex !== "unknown" ? sexLabel[full.sex] : null;
  const age = full ? ageText(full, today) : null;

  return (
    <>
      <PageHeader
        title={patient ? `Consultation for ${patient.full_name}` : "Consultation"}
        back={
          appointment && can("appointments:read")
            ? { href: `/appointments/${appointmentId}`, label: "Appointment" }
            : patient && can("patients:read")
              ? { href: `/patients/${patient.id}?tab=consultations`, label: "Patient chart" }
              : undefined
        }
        meta={
          <>
            {patient &&
              (can("patients:read") ? (
                <TextLink href={`/patients/${patient.id}`}>
                  <Ident>{patient.patient_number}</Ident>
                </TextLink>
              ) : (
                <Ident>{patient.patient_number}</Ident>
              ))}
            {sex && <span className="text-ink">{sex}</span>}
            {age && <span className="tabular text-ink">{age}</span>}
            {doctor && <span>Doctor: {doctor.full_name}</span>}
            {appointment && (
              <span>
                Visit <DayText day={appointment.queue_date} />
              </span>
            )}
            {appointment && <AppointmentStatusMark status={appointment.status} />}
            {consultation?.signed_at && (
              <span>
                Signed <DateTimeText iso={consultation.signed_at} />
              </span>
            )}
          </>
        }
      />

      {patient && can("medical_history:read") && <AllergyBanner patientId={patient.id} className="" />}
      {appt.error && !isForbidden(appt.error) && (
        <ErrorNotice compact className="mt-4" error={appt.error} onRetry={() => appt.refetch()} />
      )}
      {detail.error && <ErrorNotice compact className="mt-4" error={detail.error} onRetry={() => detail.refetch()} />}
      {readOnlyReason && <p className="mt-3 text-sm text-ink-2">{readOnlyReason}</p>}

      {/* The context column (versions, notes) exists only once there is a consultation. */}
      <div
        className={
          consultation ? "mt-6 grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" : "mt-6 grid max-w-3xl gap-6"
        }
      >
        <div className="min-w-0 space-y-6">
          {editable ? (
            <ConsultationEditor
              appointmentId={appointmentId}
              consultation={consultation}
              visitDay={appointment?.queue_date ?? null}
              patientName={patient?.full_name ?? null}
              openBlockedReason={appointment ? (openBlocked[appointment.status] ?? null) : null}
              barContext={patient ? <AllergyLine patientId={patient.id} patientName={patient.full_name} /> : undefined}
            />
          ) : consultation ? (
            <Section
              title="Consultation"
              actions={
                <span className="flex items-center gap-2 text-sm text-ink-2">
                  <ConsultationStatusMark status={consultation.current.status} />
                  <span className="tabular">version {consultation.current.version}</span>
                </span>
              }
            >
              <ConsultationSnapshot content={consultation.current} />
            </Section>
          ) : (
            <Section>
              <EmptyState title="No consultation yet" className="py-8">
                No consultation has been opened for this appointment. The appointment&rsquo;s doctor opens it once the
                patient is called in.
              </EmptyState>
            </Section>
          )}

          {consultation && identity && can("prescriptions:read") && (
            <ConsultationPrescriptions
              consultationId={consultation.id}
              patient={identity}
              canPrescribe={canPrescribe}
            />
          )}
        </div>

        {consultation && (
          <aside className="min-w-0 space-y-6" aria-label="Consultation context">
            <VersionHistory versions={versions ?? []} loading={!versions && detail.isFetching} />
            <ConsultationNotes consultationId={consultation.id} />
          </aside>
        )}
      </div>
    </>
  );
}

/* --------------------------------------------------------- version history */

function VersionHistory({ versions, loading }: { versions: ConsultationVersion[]; loading: boolean }) {
  const [selected, setSelected] = useState<ConsultationVersion | null>(null);
  const latest = versions[versions.length - 1]?.version;

  return (
    <Section title="Versions" description="Oldest first. Choose one to read it.">
      {loading ? (
        <LoadingBlock label="Loading versions" className="py-6" />
      ) : versions.length === 0 ? (
        <p className="text-sm text-ink-3">No versions to show.</p>
      ) : (
        <ol className="-mx-2">
          {versions.map((v) => (
            <li key={v.version}>
              <button
                type="button"
                onClick={() => setSelected(v)}
                className="w-full rounded-md px-2 py-2 text-left hover:bg-paper"
              >
                <span className="flex flex-wrap items-center justify-between gap-x-3">
                  <span className="font-semibold tabular">
                    Version {v.version}
                    {v.version === latest && <span className="ml-1.5 text-xs font-normal text-ink-3">current</span>}
                  </span>
                  <ConsultationStatusMark status={v.status} />
                </span>
                <span className="block text-sm text-ink-2">
                  <Person person={v.recorded_by} />, <DateTimeText iso={v.recorded_at} />
                </span>
                {v.change_reason && (
                  <span className="mt-0.5 block text-sm text-ink-2">Reason: {v.change_reason}</span>
                )}
              </button>
            </li>
          ))}
        </ol>
      )}

      <Dialog
        open={selected !== null}
        onOpenChange={(o) => !o && setSelected(null)}
        title={selected ? `Version ${selected.version}` : "Version"}
        description={
          selected ? (
            <span className="inline-flex flex-wrap items-center gap-x-2">
              <ConsultationStatusMark status={selected.status} />
              <span>
                Recorded by <Person person={selected.recorded_by} />, <DateTimeText iso={selected.recorded_at} />
              </span>
            </span>
          ) : undefined
        }
        size="lg"
      >
        {selected && (
          <div className="space-y-4">
            {selected.change_reason && (
              <p className="text-sm text-ink-2">Reason for the change: {selected.change_reason}</p>
            )}
            <ConsultationSnapshot content={selected} />
          </div>
        )}
      </Dialog>
    </Section>
  );
}
