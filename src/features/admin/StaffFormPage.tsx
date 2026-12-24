"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import { useDepartments, useSpecializations } from "@/api/lookups";
import type { Page, Staff, StaffType } from "@/api/types";
import { LostCreateNotice } from "@/components/LostCreateNotice";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  DateInput,
  Field,
  FormActions,
  FormError,
  Input,
  Notice,
  PageHeader,
  Section,
  Select,
  Textarea,
  fieldAria,
} from "@/components/ui";
import { employmentTypeLabel, options, staffTypeLabel } from "@/lib/labels";
import { serverFormError } from "@/lib/forms";
import { invalidateStaff } from "./api";
import {
  ADMIN_DEPT_HINT,
  CheckList,
  MedRegHint,
  PRACTICE_DEPT_HINT,
  doctorTextShape,
  medRegField,
  staffBaseShape,
} from "./staffForm";
import Box from "@mui/material/Box";

export function StaffFormPage() {
  return (
    <Guard all={["staff:manage"]}>
      <NewStaff />
    </Guard>
  );
}

const STAFF_TYPES = Object.keys(staffTypeLabel) as [StaffType, ...StaffType[]];

const schema = z
  .object({
    ...staffBaseShape,
    staff_type: z.string().refine((v) => (STAFF_TYPES as string[]).includes(v), "Choose the type of staff."),
    doctor: z.object({
      medical_registration_number: z.string(),
      ...doctorTextShape,
      specialization_ids: z.array(z.string()),
      department_ids: z.array(z.string()),
    }),
  })
  .superRefine((v, ctx) => {
    if (v.staff_type !== "doctor") return;
    const r = medRegField.safeParse(v.doctor.medical_registration_number);
    if (!r.success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["doctor", "medical_registration_number"],
        message: v.doctor.medical_registration_number.trim()
          ? (r.error.issues[0]?.message ?? "Check the registration number.")
          : "A doctor needs a medical registration number.",
      });
    }
  });
type In = z.input<typeof schema>;
type Out = z.output<typeof schema>;

const FIELDS = [
  "full_name",
  "staff_type",
  "employment_type",
  "designation",
  "phone",
  "email",
  "department_id",
  "hire_date",
  "doctor",
] as const;

function NewStaff() {
  const router = useRouter();
  const qc = useQueryClient();
  const departments = useDepartments();
  const specializations = useSpecializations();
  const [topError, setTopError] = useState<unknown>(null);
  /** The name sent when no answer came: check the register before adding again. */
  const [lost, setLost] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors, isSubmitting },
  } = useForm<In, unknown, Out>({
    resolver: zodResolver(schema),
    defaultValues: {
      full_name: "",
      staff_type: "",
      employment_type: "full_time",
      designation: "",
      phone: "",
      email: "",
      department_id: "",
      hire_date: "",
      doctor: {
        medical_registration_number: "",
        qualifications: "",
        bio: "",
        specialization_ids: [],
        department_ids: [],
      },
    },
  });
  const isDoctor = useWatch({ control, name: "staff_type" }) === "doctor";

  const onSubmit = async (v: Out) => {
    setTopError(null);
    const { doctor, ...rest } = v;
    const body: Record<string, unknown> = Object.fromEntries(Object.entries(rest).filter(([, x]) => x !== null));
    // Only doctors send a doctor object; for anyone else the API refuses it.
    if (v.staff_type === "doctor") {
      body.doctor = {
        medical_registration_number: doctor.medical_registration_number.trim().toUpperCase(),
        ...(doctor.qualifications ? { qualifications: doctor.qualifications } : {}),
        ...(doctor.bio ? { bio: doctor.bio } : {}),
        specialization_ids: doctor.specialization_ids,
        department_ids: doctor.department_ids,
      };
    }
    try {
      const created = await api.post<Staff>("/staff", body);
      invalidateStaff(qc);
      toast.success(`Added ${created.full_name} as ${created.employee_number}`);
      router.push(`/admin/staff/${created.id}`);
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        invalidateStaff(qc);
        setLost(v.full_name);
      } else setTopError(serverFormError(err, setError, FIELDS));
    }
  };

  const e = errors;
  const deptOptions = departments.data ?? [];

  return (
    <>
      <PageHeader
        title="Add staff member"
        back={{ href: "/admin/staff", label: "Staff register" }}
        description="The employee number is given automatically. To let them sign in, invite an account and link it from the staff record afterwards."
      />
      <Box
        component="form"
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        sx={{ maxWidth: "768px", "& > :not(:last-child)": { mb: 2.5 } }}
      >
        <FormError error={topError} />
        {lost && (
          <LostCreateNotice
            title="We couldn't confirm the staff member was added"
            name={lost}
            search={async (search, signal) => {
              const page = await api.get<Page<Staff>>("/staff", { search, limit: 10, include_inactive: true }, signal);
              return page.items.map((s) => ({ id: s.id, href: `/admin/staff/${s.id}`, label: `${s.full_name}, ${s.employee_number}` }));
            }}
            onNotThere={() => setLost(null)}
          />
        )}

        <Section title="Person">
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
            <Field
              label="Full name"
              htmlFor="full_name"
              error={e.full_name?.message}
              required
              sx={{ gridColumn: { sm: "span 2 / span 2" } }}
            >
              <Input
                {...fieldAria("full_name", e.full_name?.message)}
                maxLength={200}
                autoFocus
                autoComplete="off"
                {...register("full_name")}
              />
            </Field>
            <Field
              label="Type"
              htmlFor="staff_type"
              error={e.staff_type?.message}
              hint="A doctor's type can't be changed later, and nobody becomes a doctor by editing."
              required
            >
              <Select {...fieldAria("staff_type", e.staff_type?.message, true)} {...register("staff_type")}>
                <option value="" disabled>
                  Choose
                </option>
                {options(staffTypeLabel).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Employment" htmlFor="employment_type" error={e.employment_type?.message}>
              <Select {...fieldAria("employment_type", e.employment_type?.message)} {...register("employment_type")}>
                {options(employmentTypeLabel).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Designation"
              htmlFor="designation"
              error={e.designation?.message}
              hint="Job title, like Senior consultant."
              optional
            >
              <Input
                {...fieldAria("designation", e.designation?.message, true)}
                maxLength={100}
                {...register("designation")}
              />
            </Field>
            <Field label="Joined on" htmlFor="hire_date" error={e.hire_date?.message} optional>
              <DateInput {...fieldAria("hire_date", e.hire_date?.message)} {...register("hire_date")} />
            </Field>
            <Field label="Phone" htmlFor="phone" error={e.phone?.message} optional>
              <Input {...fieldAria("phone", e.phone?.message)} type="tel" maxLength={30} {...register("phone")} />
            </Field>
            <Field label="Email" htmlFor="email" error={e.email?.message} optional>
              <Input {...fieldAria("email", e.email?.message)} type="email" {...register("email")} />
            </Field>
            <Field
              label="Administrative department"
              htmlFor="department_id"
              error={e.department_id?.message}
              hint={ADMIN_DEPT_HINT}
              optional
              sx={{ gridColumn: { sm: "span 2 / span 2" } }}
            >
              <Select {...fieldAria("department_id", e.department_id?.message, true)} {...register("department_id")}>
                <option value="">None</option>
                {deptOptions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </Select>
            </Field>
          </Box>
        </Section>

        {isDoctor && (
          <Section
            title="Doctor profile"
            description="Patients book with doctors by specialization and practice department."
          >
            <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
              <Field
                label="Medical registration number"
                htmlFor="mrn"
                error={e.doctor?.medical_registration_number?.message}
                hint={<MedRegHint />}
                required
              >
                <Input
                  {...fieldAria("mrn", e.doctor?.medical_registration_number?.message, true)}
                  sx={{ fontFamily: "'Roboto Mono', ui-monospace, SFMono-Regular, monospace", textTransform: "uppercase" }}
                  maxLength={50}
                  autoComplete="off"
                  {...register("doctor.medical_registration_number")}
                />
              </Field>
              <Field
                label="Qualifications"
                htmlFor="qualifications"
                error={e.doctor?.qualifications?.message}
                hint="Like MBBS, FCPS (Medicine)."
                optional
              >
                <Input
                  {...fieldAria("qualifications", e.doctor?.qualifications?.message, true)}
                  maxLength={500}
                  {...register("doctor.qualifications")}
                />
              </Field>
              <Field
                label="Short biography"
                htmlFor="bio"
                error={e.doctor?.bio?.message}
                optional
                sx={{ gridColumn: { sm: "span 2 / span 2" } }}
              >
                <Textarea
                  {...fieldAria("bio", e.doctor?.bio?.message)}
                  rows={3}
                  maxLength={2000}
                  {...register("doctor.bio")}
                />
              </Field>
              <Box sx={{ gridColumn: { sm: "span 2 / span 2" } }}>
                <Controller
                  control={control}
                  name="doctor.department_ids"
                  render={({ field }) => (
                    <CheckList
                      legend="Practice departments"
                      hint={PRACTICE_DEPT_HINT}
                      items={deptOptions.map((d) => ({ id: d.id, label: d.name }))}
                      value={field.value}
                      onChange={field.onChange}
                      error={e.doctor?.department_ids?.message}
                      empty="No active departments."
                    />
                  )}
                />
              </Box>
              <Box sx={{ gridColumn: { sm: "span 2 / span 2" } }}>
                <Controller
                  control={control}
                  name="doctor.specialization_ids"
                  render={({ field }) => (
                    <CheckList
                      legend="Specializations"
                      items={(specializations.data ?? []).map((s) => ({ id: s.id, label: s.name }))}
                      value={field.value}
                      onChange={field.onChange}
                      error={e.doctor?.specialization_ids?.message}
                      empty="No active specializations."
                    />
                  )}
                />
              </Box>
            </Box>
          </Section>
        )}
        {isDoctor && (
          <Notice tone="calm">
            After saving, link the doctor&apos;s sign-in account from their staff record so they can see their own queue
            and schedule, then set their weekly schedule.
          </Notice>
        )}

        <FormActions>
          <Button variant="ghost" onClick={() => router.push("/admin/staff")} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={isSubmitting} disabledReason={lost ? "Check the staff register first." : null}>
            Add staff member
          </Button>
        </FormActions>
      </Box>
    </>
  );
}
