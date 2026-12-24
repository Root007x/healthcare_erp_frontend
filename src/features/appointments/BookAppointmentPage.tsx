"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { Appointment, Doctor, PatientRef, Slot } from "@/api/types";
import { useDoctors } from "@/api/lookups";
import { config } from "@/config";
import { Guard } from "@/components/shell/Guard";
import {
  Checkbox,
  AppointmentStatusMark,
  Button,
  ButtonLink,
  ErrorNotice,
  Field,
  FormError,
  LoadingBlock,
  Notice,
  PageHeader,
  Section,
  Select,
  Textarea,
  WithReason,
  fieldAria,
} from "@/components/ui";
import { useHospitalToday } from "@/lib/hooks";
import { nullIfBlank } from "@/lib/forms";
import { formatTime, formatWeekdayDay, addDays, isValidDay } from "@/lib/time";
import { usePatient } from "@/features/patients/api";
import { DoctorPicker, DoctorSummary } from "@/features/doctors/DoctorPicker";
import {
  appointmentKeys,
  invalidateFrontDesk,
  useAppointment,
  SLOT_TAKEN,
  slotStillFree,
} from "./api";
import { describeWhen } from "./actions";
import { PatientPicker } from "./PatientPicker";
import { DayPicker, SlotPicker } from "./SlotPicker";
import { parseChoice, referralDepartment, referralMismatch, useVisitFor, visitForProblem, VisitForSection } from "./VisitFor";
import Box from "@mui/material/Box";

const TEXT_MAX = 500;

type PresetLinks = { followUp: string | null; referral: string | null; on: string | null };

export function BookAppointmentPage() {
  const params = useSearchParams();
  const rescheduleId = params.get("reschedule");
  const presetPatient = params.get("patient");
  const presetDoctor = params.get("doctor");
  // Ids and a date only (guide: no clinical text in URLs): from the follow-up and referral lists.
  const on = params.get("on");
  const presetLinks = { followUp: params.get("follow_up"), referral: params.get("referral"), on: on && isValidDay(on) ? on : null };

  if (rescheduleId) {
    return (
      <Guard all={["appointments:manage", "appointments:read"]}>
        <Reschedule id={rescheduleId} />
      </Guard>
    );
  }
  if (params.get("mode") === "walk-in") {
    return (
      <Guard all={["appointments:manage"]}>
        <WalkIn presetPatient={presetPatient} presetDoctor={presetDoctor} presetLinks={presetLinks} />
      </Guard>
    );
  }
  return (
    <Guard all={["appointments:manage", "appointments:read"]}>
      <Book presetPatient={presetPatient} presetDoctor={presetDoctor} presetDay={params.get("day")} presetLinks={presetLinks} />
    </Guard>
  );
}

/* ------------------------------------------------------------ shared bits */

/** `undefined` = still following the ?patient= preset; `null` = cleared by the user. */
function usePatientChoice(presetId: string | null) {
  const preset = usePatient(presetId ?? undefined);
  const [picked, setPicked] = useState<PatientRef | null | undefined>(undefined);
  const fromPreset: PatientRef | null = preset.data
    ? { id: preset.data.id, patient_number: preset.data.patient_number, full_name: preset.data.full_name }
    : null;
  const value = picked === undefined ? fromPreset : picked;
  const loading = picked === undefined && !!presetId && preset.isLoading;
  return { value, set: setPicked, loading, presetError: picked === undefined ? preset.error : null };
}

function useDoctorChoice(presetId: string | null) {
  const all = useDoctors();
  const [picked, setPicked] = useState<Doctor | null | undefined>(undefined);
  const fromPreset = presetId ? (all.data?.find((d) => d.id === presetId) ?? null) : null;
  const value = picked === undefined ? fromPreset : picked;
  const loading = picked === undefined && !!presetId && all.isLoading;
  return { value, set: setPicked, loading };
}

function ReasonField({
  id,
  label,
  value,
  onChange,
  hint,
  hideLabel,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  hideLabel?: boolean;
}) {
  const length = value.trim().length;
  const error = length > TEXT_MAX ? `Keep it under ${TEXT_MAX} characters.` : undefined;
  return (
    <Field
      label={label}
      htmlFor={id}
      optional
      hideLabel={hideLabel}
      error={error}
      hint={`${hint ? `${hint} ` : ""}${length} of ${TEXT_MAX} characters.`}
    >
      <Textarea
        {...fieldAria(id, error, true)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={TEXT_MAX}
        rows={3}
      />
    </Field>
  );
}

function SubmitBar({
  summary,
  missing,
  busy,
  label,
  onSubmit,
}: {
  summary: ReactNode;
  missing: string | null;
  busy: boolean;
  label: string;
  onSubmit: () => void;
}) {
  const router = useRouter();
  return (
    <Box
      sx={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 1.5,
        borderTop: 1,
        borderColor: "divider",
        pt: 2,
      }}
    >
      <Box component="p" sx={{ minWidth: "0px", fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
        {summary}
      </Box>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
        <Button variant="ghost" onClick={() => router.back()} disabled={busy}>
          Back
        </Button>
        <WithReason reason={missing}>
          <Button variant="primary" onClick={onSubmit} loading={busy} disabled={!!missing}>
            {label}
          </Button>
        </WithReason>
      </Box>
    </Box>
  );
}

function SubmitError({ error, checkHref, checkLabel }: { error: unknown; checkHref?: string; checkLabel?: string }) {
  if (!error) return null;
  const lost = isApiError(error) && error.networkError;
  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 1 } }}>
      <FormError error={error} />
      {lost && checkHref && (
        <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
          It may have gone through.{" "}
          <Box
            component={Link}
            href={checkHref}
            sx={{ fontWeight: 500, color: "primary.main", "&:hover": { textDecoration: "underline" } }}
          >
            {checkLabel}
          </Box>{" "}
          before trying again.
        </Box>
      )}
    </Box>
  );
}

function useBookingDays() {
  const today = useHospitalToday();
  const max = addDays(today, config.bookingDaysAhead);
  return { today, max, inRange: (d: string) => d >= today && d <= max };
}

/* ------------------------------------------------------------------- book */

function Book({
  presetPatient,
  presetDoctor,
  presetDay,
  presetLinks,
}: {
  presetPatient: string | null;
  presetDoctor: string | null;
  presetDay: string | null;
  presetLinks: PresetLinks;
}) {
  const router = useRouter();
  const qc = useQueryClient();
  const { today, max, inRange } = useBookingDays();
  const patient = usePatientChoice(presetPatient);
  const doctor = useDoctorChoice(presetDoctor);
  const [day, setDay] = useState(presetDay && isValidDay(presetDay) && inRange(presetDay) ? presetDay : today);
  const [pickedDepartment, setDepartment] = useState("");
  const visitFor = useVisitFor(patient.value?.id, today, presetLinks);
  const [choice, setChoice] = useState(visitFor.presetChoice);
  const link = parseChoice(choice, visitFor);
  // A referral fixes the department when the doctor practises there.
  const department = pickedDepartment || referralDepartment(link.referral, doctor.value);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const chooseDoctor = (d: Doctor | null) => {
    doctor.set(d);
    setDepartment("");
    setSlot(null);
  };
  const chooseDay = (d: string) => {
    setDay(d);
    setSlot(null);
  };

  const mismatch = referralMismatch(link.referral, doctor.value, slot?.department.id ?? null);
  const missing = !patient.value
    ? "Choose the patient first."
    : !doctor.value
      ? "Choose a doctor."
      : mismatch
        ? "Fix the referral's doctor or department."
        : !slot
          ? "Choose a free time."
          : reason.trim().length > TEXT_MAX
            ? "Shorten the reason for visit."
            : visitForProblem(visitFor, choice);

  const submit = async () => {
    if (!patient.value || !doctor.value || !slot || missing) return;
    setBusy(true);
    setError(null);
    try {
      if (!(await slotStillFree(qc, doctor.value.id, day, department || null, slot))) {
        setSlot(null);
        setError(new Error(SLOT_TAKEN));
        setBusy(false);
        return;
      }
    } catch (err) {
      // Only the free times failed to load: nothing was booked and the choice stands.
      setError(err);
      setBusy(false);
      return;
    }
    try {
      const a = await api.post<Appointment>("/appointments", {
        patient_id: patient.value.id,
        doctor_id: doctor.value.id,
        department_id: slot.department.id,
        start_at: slot.start_at, // sent back unchanged (guide 6.9)
        reason_for_visit: nullIfBlank(reason) ?? undefined,
        ...link.body,
      });
      void invalidateFrontDesk(qc);
      toast.success(`Booked ${a.patient.full_name} with ${a.doctor.full_name}, ${describeWhen(a)}`);
      router.push(`/appointments/${a.id}`);
    } catch (err) {
      setError(err);
      if (isApiError(err) && (err.status === 409 || err.networkError)) {
        // The time was taken or the outcome is unknown: drop it and reload the slots.
        setSlot(null);
        void qc.invalidateQueries({ queryKey: appointmentKeys.availabilityAll() });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Book appointment"
        back={{ href: "/appointments", label: "Appointments" }}
        description="Choose the patient, the doctor and a free time. Times are the hospital's."
        actions={
          <ButtonLink href="/appointments/new?mode=walk-in" variant="ghost">
            Add a walk-in instead
          </ButtonLink>
        }
      />
      <Box sx={{ maxWidth: "896px", "& > :not(:last-child)": { mb: 2.5 } }}>
        <Section title="Patient">
          {patient.loading ? (
            <LoadingBlock label="Loading the patient" sx={{ py: 2 }} />
          ) : (
            <>
              {patient.presetError ? <ErrorNotice error={patient.presetError} compact sx={{ mb: 1.5 }} /> : null}
              <PatientPicker value={patient.value} onChange={patient.set} />
            </>
          )}
        </Section>

        <VisitForSection
          v={visitFor}
          choice={choice}
          onChange={(c) => {
            setChoice(c);
            setDepartment("");
            setSlot(null);
          }}
          mismatch={mismatch}
        />

        <Section title="Doctor">
          {doctor.loading ? (
            <LoadingBlock label="Loading doctors" sx={{ py: 2 }} />
          ) : (
            <DoctorPicker value={doctor.value} onChange={chooseDoctor} />
          )}
        </Section>

        {doctor.value && (
          <Section title="Day and time">
            <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
              <DayPicker value={day} onChange={chooseDay} today={today} max={max} />
              {inRange(day) ? (
                <SlotPicker
                  doctorId={doctor.value.id}
                  day={day}
                  departments={doctor.value.departments}
                  department={department}
                  onDepartmentChange={(id) => {
                    setDepartment(id);
                    setSlot(null);
                  }}
                  value={slot}
                  onChange={setSlot}
                />
              ) : (
                <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "error.main" }}>
                  Choose a day from today up to {config.bookingDaysAhead} days ahead.
                </Box>
              )}
            </Box>
          </Section>
        )}

        <Section title="Reason for visit" description="Optional.">
          <ReasonField id="reason_for_visit" label="Reason for visit" value={reason} onChange={setReason} hideLabel />
        </Section>

        <SubmitError
          error={error}
          checkHref={patient.value ? `/patients/${patient.value.id}?tab=appointments` : undefined}
          checkLabel="Check the patient's appointments"
        />
        <SubmitBar
          busy={busy}
          missing={missing}
          label="Book appointment"
          onSubmit={submit}
          summary={
            patient.value && doctor.value && slot ? (
              <>
                {patient.value.full_name} with {doctor.value.full_name}, {formatWeekdayDay(day)} at{" "}
                <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
                  {formatTime(slot.start_at)}
                </Box>
                , {slot.department.name}
              </>
            ) : (
              missing
            )
          }
        />
      </Box>
    </>
  );
}

/* ---------------------------------------------------------------- walk-in */

function WalkIn({
  presetPatient,
  presetDoctor,
  presetLinks,
}: {
  presetPatient: string | null;
  presetDoctor: string | null;
  presetLinks: PresetLinks;
}) {
  const router = useRouter();
  const qc = useQueryClient();
  const today = useHospitalToday();
  const patient = usePatientChoice(presetPatient);
  const doctor = useDoctorChoice(presetDoctor);
  const [pickedDepartment, setDepartment] = useState("");
  const visitFor = useVisitFor(patient.value?.id, today, presetLinks);
  const [choice, setChoice] = useState(visitFor.presetChoice);
  const link = parseChoice(choice, visitFor);
  const department = pickedDepartment || referralDepartment(link.referral, doctor.value);
  const [reason, setReason] = useState("");
  const [urgent, setUrgent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const departments = doctor.value?.departments ?? [];
  const departmentId = department || (departments.length === 1 ? departments[0].id : "");

  const mismatch = referralMismatch(link.referral, doctor.value, departmentId || null);
  const missing = !patient.value
    ? "Choose the patient first."
    : !doctor.value
      ? "Choose a doctor."
      : departments.length === 0
        ? "This doctor has no practice department."
        : mismatch
          ? "Fix the referral's doctor or department."
          : !departmentId
            ? "Choose the department."
            : reason.trim().length > TEXT_MAX
              ? "Shorten the reason for visit."
              : visitForProblem(visitFor, choice);

  const submit = async () => {
    if (!patient.value || !doctor.value || !departmentId || missing) return;
    setBusy(true);
    setError(null);
    try {
      const a = await api.post<Appointment>("/appointments/walk-ins", {
        patient_id: patient.value.id,
        doctor_id: doctor.value.id,
        department_id: departmentId,
        reason_for_visit: nullIfBlank(reason) ?? undefined,
        urgent,
        ...link.body,
      });
      void invalidateFrontDesk(qc);
      toast.success(
        a.urgent && a.queue_number != null
          ? `${a.patient.full_name} joined the queue as urgent. Queue number ${a.queue_number}, called in first`
          : a.queue_number != null
          ? `${a.patient.full_name} joined the queue. Queue number ${a.queue_number}`
          : `${a.patient.full_name} joined the queue`,
        { duration: 12_000 },
      );
      router.push(`/queue?doctor=${a.doctor.id}`);
    } catch (err) {
      setError(err);
      void invalidateFrontDesk(qc);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Add walk-in"
        back={{ href: "/queue", label: "Queue board" }}
        description="The patient joins the doctor's queue for today straight away and gets the next queue number. No booking or schedule is needed."
      />
      <Box sx={{ maxWidth: "896px", "& > :not(:last-child)": { mb: 2.5 } }}>
        <Section title="Patient">
          {patient.loading ? (
            <LoadingBlock label="Loading the patient" sx={{ py: 2 }} />
          ) : (
            <>
              {patient.presetError ? <ErrorNotice error={patient.presetError} compact sx={{ mb: 1.5 }} /> : null}
              <PatientPicker value={patient.value} onChange={patient.set} />
            </>
          )}
        </Section>

        <VisitForSection
          v={visitFor}
          choice={choice}
          onChange={(c) => {
            setChoice(c);
            setDepartment("");
          }}
          mismatch={mismatch}
        />

        <Section title="Doctor">
          {doctor.loading ? (
            <LoadingBlock label="Loading doctors" sx={{ py: 2 }} />
          ) : (
            <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
              <DoctorPicker
                value={doctor.value}
                onChange={(d) => {
                  doctor.set(d);
                  setDepartment("");
                }}
              />
              {doctor.value && departments.length > 1 && (
                <Field label="Department" htmlFor="walkin-dept" required sx={{ maxWidth: "320px" }}>
                  <Select id="walkin-dept" value={department} onChange={(e) => setDepartment(e.target.value)}>
                    <option value="" disabled>
                      Choose
                    </option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              {doctor.value && departments.length === 1 && (
                <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
                  Department: {departments[0].name}
                </Box>
              )}
            </Box>
          )}
        </Section>

        <Section title="Reason for visit" description="Optional.">
          <ReasonField id="walkin_reason" label="Reason for visit" value={reason} onChange={setReason} hideLabel />
          <Checkbox
            sx={{ mt: 2 }}
            label="Urgent"
            hint="Called in before everyone else waiting. Nobody already with the doctor is interrupted."
            checked={urgent}
            onChange={(e) => setUrgent(e.target.checked)}
          />
        </Section>

        <SubmitError
          error={error}
          checkHref={doctor.value ? `/queue?doctor=${doctor.value.id}` : undefined}
          checkLabel="Check the doctor's queue"
        />
        <SubmitBar
          busy={busy}
          missing={missing}
          label="Add to today's queue"
          onSubmit={submit}
          summary={
            patient.value && doctor.value ? (
              <>
                {patient.value.full_name} joins {doctor.value.full_name}&apos;s queue today
              </>
            ) : (
              missing
            )
          }
        />
      </Box>
    </>
  );
}

/* ------------------------------------------------------------- reschedule */

function Reschedule({ id }: { id: string }) {
  const { data: a, error, refetch } = useAppointment(id);
  if (error && !a) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!a) return <LoadingBlock label="Loading the appointment" />;

  if (a.status !== "scheduled") {
    return (
      <>
        <PageHeader
          title="Reschedule appointment"
          back={{ href: `/appointments/${a.id}`, label: "Back to the appointment" }}
        />
        <Notice
          tone="caution"
          title="This appointment can't be moved"
          action={
            <ButtonLink href={`/appointments/${a.id}`} size="sm">
              Open it
            </ButtonLink>
          }
        >
          Only booked appointments that haven&apos;t started can be moved. This one is{" "}
          <AppointmentStatusMark status={a.status} />.
        </Notice>
      </>
    );
  }
  return <RescheduleForm a={a} />;
}

function RescheduleForm({ a }: { a: Appointment }) {
  const router = useRouter();
  const qc = useQueryClient();
  const { today, max, inRange } = useBookingDays();
  const doctors = useDoctors();
  const doctor = doctors.data?.find((d) => d.id === a.doctor.id);
  const departments = doctor?.departments ?? [a.department];

  const [day, setDay] = useState(() => (a.queue_date >= today && a.queue_date <= max ? a.queue_date : today));
  const [department, setDepartment] = useState("");
  const [slot, setSlot] = useState<Slot | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const missing = !slot ? "Choose a new time." : note.trim().length > TEXT_MAX ? "Shorten the note." : null;

  const submit = async () => {
    if (!slot || missing) return;
    setBusy(true);
    setError(null);
    try {
      if (!(await slotStillFree(qc, a.doctor.id, day, department || null, slot))) {
        setSlot(null);
        setError(new Error(SLOT_TAKEN));
        setBusy(false);
        return;
      }
    } catch (err) {
      // Only the free times failed to load: nothing was booked and the choice stands.
      setError(err);
      setBusy(false);
      return;
    }
    try {
      const moved = await api.post<Appointment>(`/appointments/${a.id}/reschedule`, {
        start_at: slot.start_at,
        ...(slot.department.id !== a.department.id ? { department_id: slot.department.id } : {}),
        ...(nullIfBlank(note) ? { note: nullIfBlank(note) } : {}),
      });
      void invalidateFrontDesk(qc);
      toast.success(`Appointment moved to ${describeWhen(moved)}`);
      router.push(`/appointments/${a.id}`);
    } catch (err) {
      setError(err);
      if (isApiError(err) && (err.status === 409 || err.networkError)) {
        setSlot(null);
        void invalidateFrontDesk(qc);
      }
    } finally {
      setBusy(false);
    }
  };

  const doctorCard: Doctor = doctor ?? {
    id: a.doctor.id,
    employee_number: "",
    full_name: a.doctor.full_name,
    designation: null,
    qualifications: null,
    specializations: [],
    departments,
  };

  return (
    <>
      <PageHeader
        title="Reschedule appointment"
        back={{ href: `/appointments/${a.id}`, label: "Back to the appointment" }}
        description="Same patient and doctor, a new time. To change the doctor, cancel this one and book again."
      />
      <Box sx={{ maxWidth: "896px", "& > :not(:last-child)": { mb: 2.5 } }}>
        <Section title="Now booked">
          <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
            <PatientPicker value={a.patient} onChange={() => undefined} locked />
            <DoctorSummary doctor={doctorCard} />
          </Box>
          <Box component="p" sx={{ mt: 1.5, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
            Currently {describeWhen(a)}, {a.department.name}.
          </Box>
        </Section>

        <Section title="New day and time">
          <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
            <DayPicker
              value={day}
              onChange={(d) => {
                setDay(d);
                setSlot(null);
              }}
              today={today}
              max={max}
            />
            {inRange(day) ? (
              <SlotPicker
                doctorId={a.doctor.id}
                day={day}
                departments={departments}
                department={department}
                onDepartmentChange={(id) => {
                  setDepartment(id);
                  setSlot(null);
                }}
                value={slot}
                onChange={setSlot}
              />
            ) : (
              <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "error.main" }}>
                Choose a day from today up to {config.bookingDaysAhead} days ahead.
              </Box>
            )}
          </Box>
        </Section>

        <Section title="Note">
          <ReasonField
            id="reschedule_note"
            label="Note for the trail"
            value={note}
            onChange={setNote}
            hint="For example, why it moved."
          />
        </Section>

        <SubmitError error={error} checkHref={`/appointments/${a.id}`} checkLabel="Check the appointment" />
        <SubmitBar
          busy={busy}
          missing={missing}
          label="Move appointment"
          onSubmit={submit}
          summary={
            slot ? (
              <>
                Move to {formatWeekdayDay(day)} at{" "}
                <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
                  {formatTime(slot.start_at)}
                </Box>
                , {slot.department.name}
              </>
            ) : (
              missing
            )
          }
        />
      </Box>
    </>
  );
}
