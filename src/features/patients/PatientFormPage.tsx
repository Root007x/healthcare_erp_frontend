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
import type { Patient, PatientMatch } from "@/api/types";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  Checkbox,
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
import { applyServerErrors, changedFields, NATIONAL_ID, PHONE_PATIENT, stripPhone } from "@/lib/forms";
import { useHospitalToday } from "@/lib/hooks";
import { bloodGroups, sexLabel } from "@/lib/labels";
import { patientKeys, usePatient } from "./api";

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
  return (
    <Guard all={["patients:manage"]}>
      {patientId ? <EditPatient id={patientId} /> : <PatientForm />}
    </Guard>
  );
}

function EditPatient({ id }: { id: string }) {
  const { data, error, refetch } = usePatient(id);
  if (error) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!data) return <LoadingBlock />;
  return <PatientForm patient={data} />;
}

function PatientForm({ patient }: { patient?: Patient }) {
  const router = useRouter();
  const qc = useQueryClient();
  const today = useHospitalToday();
  const [schema] = useState(() => makeSchema(today));
  const [topError, setTopError] = useState<string | null>(null);
  const [matches, setMatches] = useState<PatientMatch[] | null>(null);
  const [pending, setPending] = useState<FormOutput | null>(null);
  const [nationalIdClash, setNationalIdClash] = useState<string | null>(null);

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
    const created = await api.post<Patient>("/patients", { ...body, confirm_new: confirmNew || undefined });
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
        setNationalIdClash(err.detail);
        setError("national_id", { type: "server", message: "Already registered to another patient." });
        return;
      }
      setTopError(applyServerErrors(err, setError, FIELDS));
    }
  };

  const clashNumber = nationalIdClash?.match(/P-\d+/)?.[0];

  return (
    <>
      <PageHeader
        title={patient ? `Edit ${patient.full_name}` : "Register patient"}
        back={patient ? { href: `/patients/${patient.id}`, label: "Back to the chart" } : { href: "/patients", label: "Patients" }}
        description={
          patient
            ? "Only what you change is saved. Clearing an optional field removes it."
            : "Search first: the patient may already have a card. Only the name and sex are required."
        }
      />
      <form onSubmit={handleSubmit((v) => onSubmit(v))} noValidate className="max-w-3xl space-y-5">
        <FormError message={topError} />
        {nationalIdClash && (
          <div role="alert" className="rounded-md border border-alert/30 bg-alert-soft px-3 py-2 text-sm">
            <p className="font-medium">{nationalIdClash}</p>
            {clashNumber && (
              <OpenByNumber number={clashNumber} />
            )}
          </div>
        )}

        <Section title="Identity">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" htmlFor="full_name" error={errors.full_name?.message} required className="sm:col-span-2">
              <Input {...fieldAria("full_name", errors.full_name?.message)} {...register("full_name")} autoComplete="off" autoFocus={!patient} />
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
              <Input {...fieldAria("date_of_birth", errors.date_of_birth?.message, true)} type="date" max={today} {...register("date_of_birth")} />
            </Field>
            <div className="flex items-end pb-2.5">
              <Checkbox label="The birth date is estimated" {...register("dob_is_estimated")} />
            </div>
            <Field label="National ID" htmlFor="national_id" error={errors.national_id?.message} optional>
              <Input {...fieldAria("national_id", errors.national_id?.message)} {...register("national_id")} className="font-mono uppercase" autoComplete="off" />
            </Field>
          </div>
        </Section>

        <Section title="Contact">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Phone" htmlFor="phone" error={errors.phone?.message} hint="Spaces and dashes are fine." optional>
              <Input {...fieldAria("phone", errors.phone?.message, true)} type="tel" inputMode="tel" {...register("phone")} />
            </Field>
            <Field label="Email" htmlFor="email" error={errors.email?.message} optional>
              <Input {...fieldAria("email", errors.email?.message)} type="email" {...register("email")} />
            </Field>
            <Field label="Address" htmlFor="address" error={errors.address?.message} optional className="sm:col-span-2">
              <Textarea {...fieldAria("address", errors.address?.message)} rows={2} maxLength={500} {...register("address")} />
            </Field>
          </div>
        </Section>

        <Section title="Emergency contact">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Name" htmlFor="emergency_contact_name" error={errors.emergency_contact_name?.message} optional>
              <Input {...fieldAria("emergency_contact_name", errors.emergency_contact_name?.message)} {...register("emergency_contact_name")} />
            </Field>
            <Field label="Relationship" htmlFor="emergency_contact_relationship" error={errors.emergency_contact_relationship?.message} optional>
              <Input {...fieldAria("emergency_contact_relationship", errors.emergency_contact_relationship?.message)} maxLength={50} {...register("emergency_contact_relationship")} />
            </Field>
            <Field label="Phone" htmlFor="emergency_contact_phone" error={errors.emergency_contact_phone?.message} optional>
              <Input {...fieldAria("emergency_contact_phone", errors.emergency_contact_phone?.message)} type="tel" {...register("emergency_contact_phone")} />
            </Field>
          </div>
        </Section>

        <FormActions>
          <Button variant="ghost" onClick={() => router.back()} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={isSubmitting} disabled={!!patient && !isDirty}>
            {patient ? "Save changes" : "Register patient"}
          </Button>
        </FormActions>
      </form>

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
    <button
      type="button"
      disabled={busy}
      className="mt-1 font-semibold text-scrub hover:underline"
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
      Open patient <span className="ident">{number}</span>
    </button>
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
      <ul className="divide-y divide-rule">
        {matches?.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div>
              <p className="font-semibold">
                {m.full_name} <Ident className="ml-1 text-ink-2">{m.patient_number}</Ident>
              </p>
              <p className="text-sm text-ink-2">
                {sexLabel[m.sex]}
                {m.date_of_birth && (
                  <>
                    , born <DayText day={m.date_of_birth} />
                  </>
                )}
                {m.phone && <>, {m.phone}</>}
              </p>
            </div>
            <Link href={`/patients/${m.id}`} className="text-sm font-semibold text-scrub hover:underline">
              Open this patient
            </Link>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
