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
import { ConsultationReferrals } from "@/features/referrals/ConsultationReferrals";
import { ConsultationDocuments } from "@/features/documents/ConsultationDocuments";
import { ImagingOrdersSection } from "@/features/imaging/ImagingOrdersSection";
import { LabOrdersSection } from "@/features/lab/LabOrdersSection";
import { ConsultationSnapshot, ConsultationStatusMark } from "./shared";
import Box from "@mui/material/Box";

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
            {sex && (
              <Box component="span" sx={{ color: "text.primary" }}>
                {sex}
              </Box>
            )}
            {age && (
              <Box component="span" sx={{ fontVariantNumeric: "tabular-nums", color: "text.primary" }}>
                {age}
              </Box>
            )}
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

      {patient && can("medical_history:read") && <AllergyBanner patientId={patient.id} sx={{}} />}
      {appt.error && !isForbidden(appt.error) && (
        <ErrorNotice compact sx={{ mt: 2 }} error={appt.error} onRetry={() => appt.refetch()} />
      )}
      {detail.error && <ErrorNotice compact sx={{ mt: 2 }} error={detail.error} onRetry={() => detail.refetch()} />}
      {readOnlyReason && (
        <Box component="p" sx={{ mt: 1.5, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
          {readOnlyReason}
        </Box>
      )}

      {/* The context column (versions, notes) exists only once there is a consultation. */}
      <Box
        sx={{
          mt: 3,
          display: "grid",
          gap: 3,
          ...(consultation ? { gridTemplateColumns: { lg: "minmax(0, 2fr) minmax(0, 1fr)" } } : { maxWidth: "768px" }),
        }}
      >
        <Box sx={{ minWidth: "0px", "& > :not(:last-child)": { mb: 3 } }}>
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
                <Box
                  component="span"
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 1,
                    fontSize: "0.875rem",
                    lineHeight: "1.3rem",
                    color: "text.secondary",
                  }}
                >
                  <ConsultationStatusMark status={consultation.current.status} />
                  <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
                    version {consultation.current.version}
                  </Box>
                </Box>
              }
            >
              <ConsultationSnapshot content={consultation.current} />
            </Section>
          ) : (
            <Section>
              <EmptyState title="No consultation yet" sx={{ py: 4 }}>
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

          {consultation && patient && doctor && can("consultations:read") && (
            <ConsultationReferrals
              consultationId={consultation.id}
              patientId={patient.id}
              patientName={patient.full_name}
              doctorId={doctor.id}
              canRefer={editable}
            />
          )}

          {consultation && patient && can("lab:read") && (
            <LabOrdersSection
              from={{ kind: "consultation", consultationId: consultation.id }}
              patientId={patient.id}
              patientName={patient.full_name}
              canOrder={isTheDoctor && isAuthor && can("lab:order")}
            />
          )}

          {consultation && patient && can("imaging:read") && (
            <ImagingOrdersSection
              from={{ kind: "consultation", consultationId: consultation.id }}
              patientId={patient.id}
              patientName={patient.full_name}
              canOrder={isTheDoctor && isAuthor && can("imaging:order")}
            />
          )}

          {consultation && patient && can("consultations:read") && (
            <ConsultationDocuments
              consultationId={consultation.id}
              patientId={patient.id}
              patientName={patient.full_name}
              visitDay={appointment?.queue_date ?? null}
              hasDiagnosis={(consultation.current.diagnoses?.length ?? 0) > 0}
              canIssue={editable}
            />
          )}
        </Box>

        {consultation && (
          <Box
            component="aside"
            sx={{ minWidth: "0px", "& > :not(:last-child)": { mb: 3 } }}
            aria-label="Consultation context"
          >
            <VersionHistory versions={versions ?? []} loading={!versions && detail.isFetching} />
            <ConsultationNotes consultationId={consultation.id} />
          </Box>
        )}
      </Box>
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
        <LoadingBlock label="Loading versions" sx={{ py: 3 }} />
      ) : versions.length === 0 ? (
        <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
          No versions to show.
        </Box>
      ) : (
        <Box component="ol" sx={{ mx: -1 }}>
          {versions.map((v) => (
            <li key={v.version}>
              <Box
                component="button"
                type="button"
                onClick={() => setSelected(v)}
                sx={{
                  width: "100%",
                  borderRadius: "4px",
                  px: 1,
                  py: 1,
                  textAlign: "left",
                  "&:hover": { bgcolor: "background.default" },
                }}
              >
                <Box
                  component="span"
                  sx={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    columnGap: 1.5,
                  }}
                >
                  <Box component="span" sx={{ fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>
                    Version {v.version}
                    {v.version === latest && (
                      <Box
                        component="span"
                        sx={{
                          ml: 0.75,
                          fontSize: "0.78rem",
                          lineHeight: "1.1rem",
                          fontWeight: 400,
                          color: "text.muted",
                        }}
                      >
                        current
                      </Box>
                    )}
                  </Box>
                  <ConsultationStatusMark status={v.status} />
                </Box>
                <Box
                  component="span"
                  sx={{ display: "block", fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}
                >
                  <Person person={v.recorded_by} />, <DateTimeText iso={v.recorded_at} />
                </Box>
                {v.change_reason && (
                  <Box
                    component="span"
                    sx={{
                      mt: 0.25,
                      display: "block",
                      fontSize: "0.875rem",
                      lineHeight: "1.3rem",
                      color: "text.secondary",
                    }}
                  >
                    Reason: {v.change_reason}
                  </Box>
                )}
              </Box>
            </li>
          ))}
        </Box>
      )}

      <Dialog
        open={selected !== null}
        onOpenChange={(o) => !o && setSelected(null)}
        title={selected ? `Version ${selected.version}` : "Version"}
        description={
          selected ? (
            <Box component="span" sx={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", columnGap: 1 }}>
              <ConsultationStatusMark status={selected.status} />
              <span>
                Recorded by <Person person={selected.recorded_by} />, <DateTimeText iso={selected.recorded_at} />
              </span>
            </Box>
          ) : undefined
        }
        size="lg"
      >
        {selected && (
          <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
            {selected.change_reason && (
              <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
                Reason for the change: {selected.change_reason}
              </Box>
            )}
            <ConsultationSnapshot content={selected} />
          </Box>
        )}
      </Dialog>
    </Section>
  );
}
