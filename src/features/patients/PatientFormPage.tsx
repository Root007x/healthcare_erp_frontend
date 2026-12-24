"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { Page, Patient, PatientMatch } from "@/api/types";
import { LostCreateNotice } from "@/components/LostCreateNotice";
import { Guard } from "@/components/shell/Guard";
import {
  ButtonLink,
  Notice,
  Button,
  Checkbox,
  DateInput,
  DayText,
  Dialog,
  ErrorNotice,
  Field,
  FormActions,
  FormError,
  Ident,
  Input,
  LoadingBlock,
  PageHeader,
  Section,
  Select,
  Textarea,
  fieldAria,
} from "@/components/ui";
import { serverFormError, changedFields, NATIONAL_ID, PHONE_PATIENT, stripPhone } from "@/lib/forms";
import { useHospitalToday } from "@/lib/hooks";
import { bloodGroups, sexLabel } from "@/lib/labels";
import { formatDay, hospitalDayOf } from "@/lib/time";
import { patientKeys, usePatient } from "./api";
import Box from "@mui/material/Box";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters.`)
    .transform((v) => (v === "" ? null : v));

const optionalPhone = z
  .string()
  .transform((v) => stripPhone(v.trim()))
  .refine((v) => v === "" || PHONE_PATIENT.test(v), "Use 5 to 15 digits, optionally starting with +.")
  .transform((v) => (v === "" ? null : v));

function makeSchema(today: string) {
  return z
    .object({
      full_name: z.string().trim().min(2, "Enter the full name (at least 2 characters).").max(200),
      sex: z.enum(["male", "female", "other", "unknown"], { message: "Choose one." }),
      date_of_birth: z
        .string()
        .refine((v) => v === "" || v <= today, "The birth date can't be in the future.")
        .transform((v) => (v === "" ? null : v)),
      dob_is_estimated: z.boolean(),
      blood_group: z.string().transform((v) => (v === "" ? null : v)),
      phone: optionalPhone,
      sms_reminders: z.boolean(),
      email: z
        .string()
        .trim()
        .refine((v) => v === "" || z.string().email().safeParse(v).success, "Enter a valid email address.")
        .transform((v) => (v === "" ? null : v)),
      national_id: z
        .string()
        .trim()
        .refine((v) => v === "" || NATIONAL_ID.test(v), "4 to 30 letters, digits or dashes.")
        .transform((v) => (v === "" ? null : v.toUpperCase())),
      address: optionalText(500),
      emergency_contact_name: z
        .string()
        .trim()
        .refine((v) => v === "" || (v.length >= 2 && v.length <= 200), "2 to 200 characters.")
        .transform((v) => (v === "" ? null : v)),
      emergency_contact_relationship: optionalText(50),
      emergency_contact_phone: optionalPhone,
    })
    .refine((v) => !v.dob_is_estimated || v.date_of_birth, {
      path: ["date_of_birth"],
      message: "Enter an estimated birth date, or untick “estimated”.",
    });
}

type FormInput = z.input<ReturnType<typeof makeSchema>>;
type FormOutput = z.output<ReturnType<typeof makeSchema>>;

const FIELDS = [
  "full_name",
  "sex",
  "date_of_birth",
  "dob_is_estimated",
  "blood_group",
  "phone",
  "sms_reminders",
  "email",
  "national_id",
  "address",
  "emergency_contact_name",
  "emergency_contact_relationship",
  "emergency_contact_phone",
] as const;

function toForm(p?: Patient): FormInput {
  return {
    full_name: p?.full_name ?? "",
    sex: (p?.sex ?? "") as FormInput["sex"],
    date_of_birth: p?.date_of_birth ?? "",
    dob_is_estimated: p?.dob_is_estimated ?? false,
    blood_group: p?.blood_group ?? "",
    phone: p?.phone ?? "",
    // Guide 3.3: on unless the patient asks not to be texted.
    sms_reminders: p?.sms_reminders ?? true,
    email: p?.email ?? "",
    national_id: p?.national_id ?? "",
    address: p?.address ?? "",
    emergency_contact_name: p?.emergency_contact_name ?? "",
    emergency_contact_relationship: p?.emergency_contact_relationship ?? "",
    emergency_contact_phone: p?.emergency_contact_phone ?? "",
  };
}

/** Normalised view of an existing patient, to diff against for PATCH. */
function original(p: Patient): Partial<FormOutput> {
  return {
    full_name: p.full_name,
    sex: p.sex,
    date_of_birth: p.date_of_birth,
    dob_is_estimated: p.dob_is_estimated,
    blood_group: p.blood_group,
    phone: p.phone,
    sms_reminders: p.sms_reminders,
    email: p.email,
    national_id: p.national_id,
    address: p.address,
    emergency_contact_name: p.emergency_contact_name,
    emergency_contact_relationship: p.emergency_contact_relationship,
    emergency_contact_phone: p.emergency_contact_phone,
  };
}

export function PatientFormPage() {
  const { patientId } = useParams<{ patientId?: string }>();
  return <Guard all={["patients:manage"]}>{patientId ? <EditPatient id={patientId} /> : <PatientForm />}</Guard>;
}

function EditPatient({ id }: { id: string }) {
  const { data, error, refetch } = usePatient(id);
  if (error) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!data) return <LoadingBlock />;
  if (data.merged_into)
    return (
      <>
        <PageHeader title={`Edit ${data.full_name}`} back={{ href: `/patients/${data.id}`, label: "Back to the chart" }} />
        <Notice
          tone="caution"
          title={`Merged into ${data.merged_into.patient_number}`}
          action={
            <ButtonLink href={`/patients/${data.merged_into.id}/edit`} size="sm">
              Edit {data.merged_into.patient_number}
            </ButtonLink>
          }
        >
          This record can&apos;t be changed any more. Change the details on the record that was kept.
        </Notice>
      </>
    );
  return <PatientForm patient={data} />;
}

function PatientForm({ patient }: { patient?: Patient }) {
  const router = useRouter();
  const qc = useQueryClient();
  const today = useHospitalToday();
  const [schema] = useState(() => makeSchema(today));
  const [topError, setTopError] = useState<unknown>(null);
  const [matches, setMatches] = useState<PatientMatch[] | null>(null);
  const [pending, setPending] = useState<FormOutput | null>(null);
  const [nationalIdClash, setNationalIdClash] = useState<string | null>(null);
  /** The name sent when no answer came: check the patients before registering again. */
  const [lost, setLost] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(schema),
    defaultValues: toForm(patient),
  });

  useEffect(() => reset(toForm(patient)), [patient, reset]);

  const create = async (values: FormOutput, confirmNew = false) => {
    const body = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null && v !== ""));
    let created: Patient;
    try {
      created = await api.post<Patient>("/patients", { ...body, confirm_new: confirmNew || undefined });
    } catch (err) {
      if (!isApiError(err) || !err.networkError) throw err;
      void qc.invalidateQueries({ queryKey: patientKeys.all });
      setMatches(null);
      setPending(null);
      setLost(values.full_name);
      return;
    }
    void qc.invalidateQueries({ queryKey: patientKeys.all });
    toast.success(`Registered ${created.full_name} as ${created.patient_number}`);
    router.push(`/patients/${created.id}`);
  };

  const onSubmit = async (values: FormOutput) => {
    setTopError(null);
    setNationalIdClash(null);
    try {
      if (!patient) {
        await create(values);
        return;
      }
      const diff = changedFields(original(patient), values);
      if (Object.keys(diff).length === 0) {
        router.push(`/patients/${patient.id}`);
        return;
      }
      await api.patch<Patient>(`/patients/${patient.id}`, diff);
      void qc.invalidateQueries({ queryKey: patientKeys.all });
      toast.success("Patient details saved");
      router.push(`/patients/${patient.id}`);
    } catch (err) {
      if (isApiError(err) && err.status === 409) {
        const m = err.body.matches as PatientMatch[] | undefined;
        if (m && m.length) {
          setMatches(m);
          setPending(values);
          return;
        }
        // Only a number that was sent can be the one already registered.
        const sent = patient ? changedFields(original(patient), values).national_id : values.national_id;
        if (!sent) {
          setTopError(err);
          return;
        }
        setNationalIdClash(err.detail);
        setError("national_id", { type: "server", message: "Already registered to another patient." });
        return;
      }
      setTopError(serverFormError(err, setError, FIELDS));
    }
  };

  const clashNumber = nationalIdClash?.match(/P-\d+/)?.[0];

  return (
    <>
      <PageHeader
        title={patient ? `Edit ${patient.full_name}` : "Register patient"}
        back={
          patient
            ? { href: `/patients/${patient.id}`, label: "Back to the chart" }
            : { href: "/patients", label: "Patients" }
        }
        description={
          patient
            ? "Only what you change is saved. Clearing an optional field removes it."
            : "Search first: the patient may already have a card. Only the name and sex are required."
        }
      />
      <Box
        component="form"
        onSubmit={handleSubmit((v) => onSubmit(v))}
        noValidate
        sx={{ maxWidth: "768px", "& > :not(:last-child)": { mb: 2.5 } }}
      >
        <FormError error={topError} />
        {lost && (
          <LostCreateNotice
            title="We couldn't confirm the patient was registered"
            name={lost}
            search={async (search, signal) => {
              const page = await api.get<Page<Patient>>("/patients", { search, limit: 10 }, signal);
              return page.items.map((p) => ({
                id: p.id,
                href: `/patients/${p.id}`,
                label: `${p.full_name}, ${p.patient_number}, registered ${formatDay(hospitalDayOf(p.created_at))}`,
              }));
            }}
            onNotThere={() => setLost(null)}
          />
        )}
        <FormError message={nationalIdClash}>{clashNumber && <OpenByNumber number={clashNumber} />}</FormError>

        <Section title="Identity">
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
            <Field
              label="Full name"
              htmlFor="full_name"
              error={errors.full_name?.message}
              required
              sx={{ gridColumn: { sm: "span 2 / span 2" } }}
            >
              <Input
                {...fieldAria("full_name", errors.full_name?.message)}
                {...register("full_name")}
                autoComplete="off"
                autoFocus={!patient}
              />
            </Field>
            <Field label="Sex" htmlFor="sex" error={errors.sex?.message} required>
              <Select {...fieldAria("sex", errors.sex?.message)} {...register("sex")}>
                <option value="" disabled>
                  Choose
                </option>
                {Object.entries(sexLabel).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Blood group" htmlFor="blood_group" optional>
              <Select {...fieldAria("blood_group")} {...register("blood_group")}>
                <option value="">Not known</option>
                {bloodGroups.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Date of birth"
              htmlFor="date_of_birth"
              error={errors.date_of_birth?.message}
              hint="If only the age is known, enter an estimated date and tick the box."
              optional
            >
              <DateInput
                {...fieldAria("date_of_birth", errors.date_of_birth?.message, true)}
                max={today}
                {...register("date_of_birth")}
              />
            </Field>
            <Box sx={{ display: "flex", alignItems: "flex-end", pb: 1.25 }}>
              <Checkbox label="The birth date is estimated" {...register("dob_is_estimated")} />
            </Box>
            <Field label="National ID" htmlFor="national_id" error={errors.national_id?.message} optional>
              <Input
                {...fieldAria("national_id", errors.national_id?.message)}
                {...register("national_id")}
                sx={{ fontFamily: "'Roboto Mono', ui-monospace, SFMono-Regular, monospace", textTransform: "uppercase" }}
                autoComplete="off"
              />
            </Field>
          </Box>
        </Section>

        <Section title="Contact">
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
            <Field
              label="Phone"
              htmlFor="phone"
              error={errors.phone?.message}
              hint="Spaces and dashes are fine."
              optional
            >
              <Input
                {...fieldAria("phone", errors.phone?.message, true)}
                type="tel"
                inputMode="tel"
                {...register("phone")}
              />
            </Field>
            <Field label="Email" htmlFor="email" error={errors.email?.message} optional>
              <Input {...fieldAria("email", errors.email?.message)} type="email" {...register("email")} />
            </Field>
            <Box sx={{ gridColumn: { sm: "span 2 / span 2" } }}>
              <Checkbox
                label="Text reminders"
                hint="Appointment reminders and follow-up dates by SMS to the phone above. Untick if the patient asks not to be texted."
                {...register("sms_reminders")}
              />
            </Box>
            <Field
              label="Address"
              htmlFor="address"
              error={errors.address?.message}
              optional
              sx={{ gridColumn: { sm: "span 2 / span 2" } }}
            >
              <Textarea
                {...fieldAria("address", errors.address?.message)}
                rows={2}
                maxLength={500}
                {...register("address")}
              />
            </Field>
          </Box>
        </Section>

        <Section title="Emergency contact">
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(3, minmax(0, 1fr))" } }}>
            <Field
              label="Name"
              htmlFor="emergency_contact_name"
              error={errors.emergency_contact_name?.message}
              optional
            >
              <Input
                {...fieldAria("emergency_contact_name", errors.emergency_contact_name?.message)}
                {...register("emergency_contact_name")}
              />
            </Field>
            <Field
              label="Relationship"
              htmlFor="emergency_contact_relationship"
              error={errors.emergency_contact_relationship?.message}
              optional
            >
              <Input
                {...fieldAria("emergency_contact_relationship", errors.emergency_contact_relationship?.message)}
                maxLength={50}
                {...register("emergency_contact_relationship")}
              />
            </Field>
            <Field
              label="Phone"
              htmlFor="emergency_contact_phone"
              error={errors.emergency_contact_phone?.message}
              optional
            >
              <Input
                {...fieldAria("emergency_contact_phone", errors.emergency_contact_phone?.message)}
                type="tel"
                {...register("emergency_contact_phone")}
              />
            </Field>
          </Box>
        </Section>

        <FormActions>
          <Button variant="ghost" onClick={() => router.back()} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={isSubmitting} disabled={!!patient && !isDirty} disabledReason={lost ? "Check the patients first." : null}>
            {patient ? "Save changes" : "Register patient"}
          </Button>
        </FormActions>
      </Box>

      <DuplicateDialog
        matches={matches}
        onClose={() => {
          setMatches(null);
          setPending(null);
        }}
        onRegisterAnyway={async () => {
          if (!pending) return;
          await create(pending, true);
        }}
      />
    </>
  );
}

function OpenByNumber({ number }: { number: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Box
      component="button"
      type="button"
      disabled={busy}
      sx={{ mt: 0.5, fontWeight: 500, color: "primary.main", "&:hover": { textDecoration: "underline" } }}
      onClick={async () => {
        setBusy(true);
        try {
          const p = await api.get<Patient>(`/patients/by-number/${encodeURIComponent(number)}`);
          router.push(`/patients/${p.id}`);
        } finally {
          setBusy(false);
        }
      }}
    >
      Open patient{" "}
      <Box component="span" sx={{ typography: "mono" }}>
        {number}
      </Box>
    </Box>
  );
}

function DuplicateDialog({
  matches,
  onClose,
  onRegisterAnyway,
}: {
  matches: PatientMatch[] | null;
  onClose: () => void;
  onRegisterAnyway: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <Dialog
      open={!!matches}
      onOpenChange={(o) => !o && onClose()}
      title="This patient may already be registered"
      description="Open the right record if it's one of these. Register a new patient only if none of them is the same person (twins, common names)."
      size="lg"
      dismissable={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Back to the form
          </Button>
          <Button
            variant="primary"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onRegisterAnyway();
              } catch (e) {
                setError(e);
              } finally {
                setBusy(false);
              }
            }}
          >
            Register as a new patient
          </Button>
        </>
      }
    >
      <FormError error={error} />
      <Box component="ul" sx={{ "& > :not(:last-child)": { borderBottom: 1, borderColor: "divider" } }}>
        {matches?.map((m) => (
          <Box
            component="li"
            key={m.id}
            sx={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 1.5,
              py: 1.5,
            }}
          >
            <div>
              <Box component="p" sx={{ fontWeight: 500 }}>
                {m.full_name} <Ident sx={{ ml: 0.5, color: "text.secondary" }}>{m.patient_number}</Ident>
              </Box>
              <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
                {sexLabel[m.sex]}
                {m.date_of_birth && (
                  <>
                    , born <DayText day={m.date_of_birth} />
                  </>
                )}
                {m.phone && <>, {m.phone}</>}
              </Box>
            </div>
            <Box
              component={Link}
              href={`/patients/${m.id}`}
              sx={{
                fontSize: "0.875rem",
                lineHeight: "1.3rem",
                fontWeight: 500,
                color: "primary.main",
                "&:hover": { textDecoration: "underline" },
              }}
            >
              Open this patient
            </Box>
          </Box>
        ))}
      </Box>
    </Dialog>
  );
}
