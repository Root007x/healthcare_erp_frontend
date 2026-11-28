"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarClock } from "lucide-react";
import { api } from "@/api/client";
import { useAllUsers, useDepartments, useRoles, useSpecializations } from "@/api/lookups";
import type { Staff, User } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  ButtonLink,
  ConfirmDialog,
  DayText,
  Dialog,
  ErrorNotice,
  Field,
  FormActions,
  FormError,
  Ident,
  Input,
  KeyValues,
  LoadingBlock,
  Notice,
  PageHeader,
  Section,
  Select,
  Textarea,
  WithReason,
  fieldAria,
} from "@/components/ui";
import { changedFields, serverFormError } from "@/lib/forms";
import { employmentTypeLabel, options, staffTypeLabel } from "@/lib/labels";
import {
  adminKeys,
  escalationReason,
  invalidateStaff,
  missingPermissions,
  permissionsOfRoles,
  useAllStaff,
  useStaffMember,
} from "./api";
import {
  ADMIN_DEPT_HINT,
  CheckList,
  MedRegHint,
  PRACTICE_DEPT_HINT,
  doctorTextShape,
  medRegField,
  staffBaseShape,
} from "./staffForm";
import { StaffStatusMark } from "./StaffPage";
import { UserStatusMark } from "./UsersPage";

export function StaffDetailPage() {
  return (
    <Guard all={["staff:read"]}>
      <StaffDetail />
    </Guard>
  );
}

function StaffDetail() {
  const { staffId } = useParams<{ staffId: string }>();
  const { data: staff, error, refetch } = useStaffMember(staffId);
  const { can, doctorId } = useAuth();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<null | "deactivate" | "reactivate">(null);
  const qc = useQueryClient();

  if (error) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!staff) return <LoadingBlock label="Opening the staff record" />;

  const manage = can("staff:manage");
  const isDoctor = staff.staff_type === "doctor";
  const canSeeSchedule = isDoctor && (can("schedules:read") || doctorId === staff.id);

  const setActive = async (is_active: boolean) => {
    try {
      const next = await api.patch<Staff>(`/staff/${staff.id}`, { is_active });
      if (next && typeof next === "object" && "id" in next) qc.setQueryData(adminKeys.staffDetail(staff.id), next);
    } finally {
      invalidateStaff(qc);
    }
    toast.success(is_active ? "Staff record reactivated" : "Staff record deactivated");
  };

  return (
    <>
      <PageHeader
        back={{ href: "/admin/staff", label: "Staff register" }}
        title={staff.full_name}
        meta={
          <>
            <Ident copy>{staff.employee_number}</Ident>
            <span>{staffTypeLabel[staff.staff_type]}</span>
            {staff.designation && <span>{staff.designation}</span>}
            <StaffStatusMark staff={staff} />
          </>
        }
        actions={
          <>
            {canSeeSchedule && (
              <ButtonLink href={`/doctors/${staff.id}/schedule`} icon={<CalendarClock className="size-4" />}>
                Schedule and leave
              </ButtonLink>
            )}
            {manage && !editing && <Button onClick={() => setEditing(true)}>Edit details</Button>}
            {manage &&
              (staff.is_active ? (
                <Button variant="quiet-danger" onClick={() => setConfirm("deactivate")}>
                  Deactivate
                </Button>
              ) : (
                <Button variant="primary" onClick={() => setConfirm("reactivate")}>
                  Reactivate
                </Button>
              ))}
          </>
        }
      />

      {!staff.is_active && (
        <Notice tone="caution" className="mb-5" title="This staff record is deactivated">
          {isDoctor
            ? "The doctor can't be booked, and their linked account no longer acts as the doctor."
            : "It no longer appears in pickers."}
        </Notice>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Details">
          {editing ? (
            <DetailsForm staff={staff} onDone={() => setEditing(false)} />
          ) : (
            <KeyValues
              items={[
                { label: "Type", value: staffTypeLabel[staff.staff_type] },
                { label: "Employment", value: staff.employment_type ? employmentTypeLabel[staff.employment_type] : null },
                { label: "Designation", value: staff.designation },
                { label: "Joined on", value: staff.joined_on ? <DayText day={staff.joined_on} /> : null },
                { label: "Phone", value: staff.phone },
                { label: "Email", value: staff.email ? <span className="break-all">{staff.email}</span> : null },
                { label: "Administrative department", value: staff.department?.name, wide: true },
              ]}
            />
          )}
        </Section>

        <LinkedAccount staff={staff} />

        {isDoctor && <DoctorProfileSection staff={staff} />}
      </div>

      <ConfirmDialog
        open={confirm === "deactivate"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Deactivate ${staff.full_name}?`}
        confirmLabel="Deactivate"
        tone="danger"
        onConfirm={() => setActive(false)}
      >
        <p>
          {isDoctor
            ? "The doctor can't be booked any more and their account stops acting as the doctor. This is refused while they head a department or still have appointments today or later; the message says how many."
            : "This is refused while they head a department."}
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === "reactivate"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Reactivate ${staff.full_name}?`}
        confirmLabel="Reactivate"
        onConfirm={() => setActive(true)}
      >
        <p>{isDoctor ? "The doctor can be booked again, and their linked account acts as the doctor again." : "They appear in pickers again."}</p>
      </ConfirmDialog>
    </>
  );
}

/* --------------------------------------------------------------- details */

const detailsSchema = z.object(staffBaseShape);
type DetailsIn = z.input<typeof detailsSchema>;
type DetailsOut = z.output<typeof detailsSchema>;
const DETAIL_FIELDS = ["full_name", "employment_type", "designation", "phone", "email", "department_id", "joined_on"] as const;

function DetailsForm({ staff, onDone }: { staff: Staff; onDone: () => void }) {
  const qc = useQueryClient();
  const departments = useDepartments();
  const [topError, setTopError] = useState<unknown>(null);
  const original: DetailsOut = {
    full_name: staff.full_name,
    employment_type: staff.employment_type,
    designation: staff.designation,
    phone: staff.phone,
    email: staff.email,
    department_id: staff.department?.id ?? null,
    joined_on: staff.joined_on,
  };
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors: e, isSubmitting, isDirty },
  } = useForm<DetailsIn, unknown, DetailsOut>({
    resolver: zodResolver(detailsSchema),
    defaultValues: {
      full_name: staff.full_name,
      employment_type: staff.employment_type ?? "",
      designation: staff.designation ?? "",
      phone: staff.phone ?? "",
      email: staff.email ?? "",
      department_id: staff.department?.id ?? "",
      joined_on: staff.joined_on ?? "",
    },
  });

  const deptOptions = useMemo(() => {
    const list = (departments.data ?? []).map((d) => ({ id: d.id, label: `${d.name} (${d.code})` }));
    if (staff.department && !list.some((d) => d.id === staff.department!.id)) {
      list.unshift({ id: staff.department.id, label: `${staff.department.name} (deactivated)` });
    }
    return list;
  }, [departments.data, staff.department]);

  const onSubmit = async (v: DetailsOut) => {
    setTopError(null);
    const diff = changedFields(original, v);
    if (Object.keys(diff).length === 0) return onDone();
    try {
      const next = await api.patch<Staff>(`/staff/${staff.id}`, diff);
      if (next && typeof next === "object" && "id" in next) qc.setQueryData(adminKeys.staffDetail(staff.id), next);
      invalidateStaff(qc);
      toast.success("Staff details saved");
      onDone();
    } catch (err) {
      setTopError(serverFormError(err, setError, DETAIL_FIELDS));
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <FormError error={topError} />
      <p className="text-sm text-ink-2">
        Type: <span className="font-semibold text-ink">{staffTypeLabel[staff.staff_type]}</span>. The type can&apos;t be changed.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name" htmlFor="sd-full_name" error={e.full_name?.message} required className="sm:col-span-2">
          <Input {...fieldAria("sd-full_name", e.full_name?.message)} maxLength={200} {...register("full_name")} />
        </Field>
        <Field label="Employment" htmlFor="sd-employment" error={e.employment_type?.message}>
          <Select {...fieldAria("sd-employment", e.employment_type?.message)} {...register("employment_type")}>
            {!staff.employment_type && <option value="">Not recorded</option>}
            {options(employmentTypeLabel).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Designation" htmlFor="sd-designation" error={e.designation?.message} optional>
          <Input {...fieldAria("sd-designation", e.designation?.message)} maxLength={100} {...register("designation")} />
        </Field>
        <Field label="Phone" htmlFor="sd-phone" error={e.phone?.message} optional>
          <Input {...fieldAria("sd-phone", e.phone?.message)} type="tel" maxLength={30} {...register("phone")} />
        </Field>
        <Field label="Email" htmlFor="sd-email" error={e.email?.message} optional>
          <Input {...fieldAria("sd-email", e.email?.message)} type="email" {...register("email")} />
        </Field>
        <Field label="Joined on" htmlFor="sd-joined" error={e.joined_on?.message} optional>
          <Input {...fieldAria("sd-joined", e.joined_on?.message)} type="date" {...register("joined_on")} />
        </Field>
        <Field
          label="Administrative department"
          htmlFor="sd-dept"
          error={e.department_id?.message}
          hint={ADMIN_DEPT_HINT}
          optional
          className="sm:col-span-2"
        >
          <Select {...fieldAria("sd-dept", e.department_id?.message, true)} {...register("department_id")}>
            <option value="">None</option>
            {deptOptions.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <FormActions>
        <Button variant="ghost" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={isSubmitting} disabled={!isDirty}>
          Save details
        </Button>
      </FormActions>
    </form>
  );
}

/* -------------------------------------------------------- linked account */

const DOCTOR_LINK_PERMS = ["schedules:read", "appointments:read", "appointments:manage"];

function LinkedAccount({ staff }: { staff: Staff }) {
  const qc = useQueryClient();
  const { can, user: me, permissions } = useAuth();
  const manage = can("staff:manage");
  const users = useAllUsers();
  const { data: roles } = useRoles();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [unlinkOpen, setUnlinkOpen] = useState(false);

  const linked: Pick<User, "id" | "full_name" | "email"> & Partial<User> | null = useMemo(() => {
    if (!staff.user_id) return null;
    const fromList = users.data?.find((u) => u.id === staff.user_id);
    if (fromList) return fromList;
    return { id: staff.user_id, full_name: staff.user?.full_name ?? null, email: staff.user?.email ?? "" };
  }, [staff.user_id, staff.user, users.data]);

  const isOwn = !!staff.user_id && staff.user_id === me?.id;
  const isDoctor = staff.staff_type === "doctor";

  // Rules beyond permissions (guide 3.12, 5.3).
  const doctorMissing = isDoctor ? DOCTOR_LINK_PERMS.filter((p) => !can(p)) : [];
  const doctorReason = doctorMissing.length
    ? `Linking or unlinking a doctor's account also needs: ${doctorMissing.join(", ")}`
    : null;
  const linkedMissing =
    linked?.roles && roles
      ? missingPermissions(
          permissionsOfRoles(
            linked.roles.map((r) => r.id),
            roles,
          ),
          permissions,
        )
      : [];
  const changeReason = doctorReason ?? escalationReason(linkedMissing);

  const unlink = async () => {
    try {
      await api.put(`/staff/${staff.id}/account`, { user_id: null });
    } finally {
      invalidateStaff(qc);
    }
    toast.success("Account unlinked");
  };

  return (
    <Section
      title="Sign-in account"
      description={
        isDoctor
          ? "The linked account acts as this doctor: their queue, schedule, consultations and prescriptions."
          : "The account this person signs in with."
      }
    >
      {linked ? (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-semibold">
              {can("users:read") ? (
                <Link href={`/admin/users/${linked.id}`} className="hover:underline">
                  {linked.full_name || linked.email || "Linked account"}
                </Link>
              ) : (
                linked.full_name || linked.email || "Linked account"
              )}
            </p>
            {linked.email && <p className="break-all text-sm text-ink-2">{linked.email}</p>}
            {linked.is_active !== undefined && linked.email_verified !== undefined && (
              <div className="mt-1">
                <UserStatusMark user={{ is_active: linked.is_active, email_verified: linked.email_verified }} />
              </div>
            )}
          </div>
          {manage && !isOwn && (
            <div className="flex flex-wrap gap-2">
              <WithReason reason={changeReason}>
                <Button onClick={() => setPickerOpen(true)} disabled={!!changeReason}>
                  Link another account
                </Button>
              </WithReason>
              <WithReason reason={changeReason}>
                <Button variant="quiet-danger" onClick={() => setUnlinkOpen(true)} disabled={!!changeReason}>
                  Unlink account
                </Button>
              </WithReason>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-2">No account is linked.</p>
          {manage && (
            <WithReason reason={doctorReason}>
              <Button variant="primary" onClick={() => setPickerOpen(true)} disabled={!!doctorReason}>
                Link account
              </Button>
            </WithReason>
          )}
        </div>
      )}
      {isOwn && (
        <p className="mt-3 text-sm text-ink-2">This is your own account. Nobody links or unlinks their own account.</p>
      )}
      {isDoctor && linked && (
        <p className="mt-3 text-xs text-ink-3">
          The link can&apos;t change while this doctor has a patient in consultation. Complete that appointment first.
        </p>
      )}

      {manage && (
        <LinkDialog
          key={pickerOpen ? "open" : "closed"}
          staff={staff}
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          users={users.data}
          usersError={users.error}
        />
      )}
      <ConfirmDialog
        open={unlinkOpen}
        onOpenChange={setUnlinkOpen}
        title="Unlink this account?"
        confirmLabel="Unlink account"
        tone="danger"
        onConfirm={unlink}
      >
        <p>
          {isDoctor
            ? "The account stops acting as this doctor at once: no queue, schedule or clinical writing for this doctor's appointments."
            : "The account stays active; it is just no longer tied to this staff record."}
        </p>
      </ConfirmDialog>
    </Section>
  );
}

function LinkDialog({
  staff,
  open,
  onOpenChange,
  users,
  usersError,
}: {
  staff: Staff;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  users: User[] | undefined;
  usersError: unknown;
}) {
  const qc = useQueryClient();
  const { can, user: me, permissions } = useAuth();
  const { data: roles } = useRoles();
  const allStaff = useAllStaff(true, open);
  const [search, setSearch] = useState("");
  const [choice, setChoice] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const linkedElsewhere = useMemo(
    () => new Set((allStaff.data ?? []).filter((s) => s.id !== staff.id && s.user_id).map((s) => s.user_id!)),
    [allStaff.data, staff.id],
  );

  // Active accounts, not yourself, not already linked to another staff record.
  const candidates = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (users ?? [])
      .filter((u) => u.is_active && u.id !== me?.id && u.id !== staff.user_id && !linkedElsewhere.has(u.id))
      .filter((u) => !needle || (u.full_name ?? "").toLowerCase().includes(needle) || u.email.toLowerCase().includes(needle))
      .map((u) => {
        const missing = roles
          ? missingPermissions(
              permissionsOfRoles(
                u.roles.map((r) => r.id),
                roles,
              ),
              permissions,
            )
          : [];
        return { user: u, missing };
      })
      .sort((a, b) => (a.user.full_name || a.user.email).localeCompare(b.user.full_name || b.user.email));
  }, [users, me?.id, staff.user_id, linkedElsewhere, search, roles, permissions]);

  const submit = async () => {
    if (!choice) return;
    setBusy(true);
    setError(null);
    try {
      await api.put(`/staff/${staff.id}/account`, { user_id: choice });
      invalidateStaff(qc);
      toast.success("Account linked");
      onOpenChange(false);
    } catch (e) {
      setError(e);
      invalidateStaff(qc);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Link an account to ${staff.full_name}`}
      description="Only active accounts that aren't linked to another staff record are listed. You can't link your own account."
      size="lg"
      dismissable={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} loading={busy} disabled={!choice}>
            Link account
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <FormError error={error} />
        {!can("users:read") ? (
          <Notice tone="caution">Choosing an account needs the users:read permission.</Notice>
        ) : usersError ? (
          <ErrorNotice error={usersError} compact />
        ) : !users || allStaff.isPending ? (
          <LoadingBlock label="Loading accounts" className="py-6" />
        ) : (
          <>
            <Field label="Find an account" htmlFor="link-search">
              <Input
                id="link-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Name or email"
                autoFocus
              />
            </Field>
            {candidates.length === 0 ? (
              <p className="py-4 text-sm text-ink-2">
                No account can be linked. Invite one from Accounts first, or unlink it from the other staff record.
              </p>
            ) : (
              <fieldset>
                <legend className="sr-only">Account</legend>
                <ul className="max-h-80 divide-y divide-rule overflow-y-auto">
                  {candidates.map(({ user: u, missing }) => {
                    const reason = escalationReason(missing);
                    const id = `link-${u.id}`;
                    return (
                      <li key={u.id} className="flex items-start gap-2.5 py-2.5">
                        <input
                          type="radio"
                          id={id}
                          name="link-account"
                          value={u.id}
                          checked={choice === u.id}
                          disabled={!!reason}
                          onChange={() => setChoice(u.id)}
                          className="mt-1 size-4 accent-scrub"
                          aria-describedby={reason ? `${id}-why` : undefined}
                        />
                        <label htmlFor={id} className="min-w-0 flex-1 text-sm">
                          <span className="font-semibold">{u.full_name || u.email}</span>
                          <span className="block break-all text-ink-2">{u.email}</span>
                          <span className="block text-xs text-ink-3">
                            {u.roles.length ? u.roles.map((r) => r.name).join(", ") : "No role"}
                            {!u.email_verified && ", invitation pending"}
                          </span>
                          {reason && (
                            <span id={`${id}-why`} className="block text-xs text-caution">
                              {reason}
                            </span>
                          )}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

/* --------------------------------------------------------- doctor profile */

const profileSchema = z.object({ medical_registration_number: medRegField, ...doctorTextShape });
type ProfileIn = z.input<typeof profileSchema>;
type ProfileOut = z.output<typeof profileSchema>;

function DoctorProfileSection({ staff }: { staff: Staff }) {
  const { can } = useAuth();
  const manage = can("staff:manage");
  const [editing, setEditing] = useState(false);
  const doctor = staff.doctor;
  if (!doctor) {
    return (
      <Section title="Doctor profile" className="lg:col-span-2">
        <p className="text-sm text-ink-2">No doctor profile was returned for this record.</p>
      </Section>
    );
  }
  return (
    <>
      <Section
        title="Doctor profile"
        actions={manage && !editing && <Button size="sm" onClick={() => setEditing(true)}>Edit profile</Button>}
      >
        {editing ? (
          <ProfileForm staff={staff} onDone={() => setEditing(false)} />
        ) : (
          <KeyValues
            columns={1}
            items={[
              { label: "Medical registration number", value: <Ident copy>{doctor.medical_registration_number}</Ident> },
              { label: "Qualifications", value: doctor.qualifications },
              { label: "Biography", value: doctor.bio ? <span className="whitespace-pre-line">{doctor.bio}</span> : null },
            ]}
          />
        )}
      </Section>
      <Section title="Where and what they practise">
        <div className="space-y-6">
          <PracticeDepartments staff={staff} />
          <Specializations staff={staff} />
        </div>
      </Section>
    </>
  );
}

function ProfileForm({ staff, onDone }: { staff: Staff; onDone: () => void }) {
  const qc = useQueryClient();
  const doctor = staff.doctor!;
  const [topError, setTopError] = useState<unknown>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors: e, isSubmitting, isDirty },
  } = useForm<ProfileIn, unknown, ProfileOut>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      medical_registration_number: doctor.medical_registration_number,
      qualifications: doctor.qualifications ?? "",
      bio: doctor.bio ?? "",
    },
  });

  const onSubmit = async (v: ProfileOut) => {
    setTopError(null);
    const diff = changedFields(
      { medical_registration_number: doctor.medical_registration_number, qualifications: doctor.qualifications, bio: doctor.bio },
      v,
    );
    if (Object.keys(diff).length === 0) return onDone();
    try {
      await api.patch(`/staff/${staff.id}/doctor-profile`, diff);
      invalidateStaff(qc);
      toast.success("Doctor profile saved");
      onDone();
    } catch (err) {
      setTopError(serverFormError(err, setError, ["medical_registration_number", "qualifications", "bio"]));
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <FormError error={topError} />
      <Field label="Medical registration number" htmlFor="dp-mrn" error={e.medical_registration_number?.message} hint={<MedRegHint />} required>
        <Input
          {...fieldAria("dp-mrn", e.medical_registration_number?.message, true)}
          className="font-mono uppercase"
          maxLength={50}
          autoComplete="off"
          {...register("medical_registration_number")}
        />
      </Field>
      <Field label="Qualifications" htmlFor="dp-qual" error={e.qualifications?.message} optional>
        <Input {...fieldAria("dp-qual", e.qualifications?.message)} maxLength={500} {...register("qualifications")} />
      </Field>
      <Field label="Short biography" htmlFor="dp-bio" error={e.bio?.message} optional>
        <Textarea {...fieldAria("dp-bio", e.bio?.message)} rows={4} maxLength={2000} {...register("bio")} />
      </Field>
      <FormActions>
        <Button variant="ghost" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={isSubmitting} disabled={!isDirty}>
          Save profile
        </Button>
      </FormActions>
    </form>
  );
}

/** Edits a complete set (PUT), offering only active items; inactive ones already held can be removed. */
function SetEditor(props: SetEditorProps) {
  // Remount when the saved set changes so the checkboxes start from it.
  const key = props.held.map((h) => h.id).sort().join(",");
  return <SetEditorInner key={key} {...props} />;
}

interface SetEditorProps {
  legend: string;
  hint?: string;
  held: { id: string; name: string }[];
  active: { id: string; name: string }[] | undefined;
  onSave: (ids: string[]) => Promise<void>;
  saveLabel: string;
  emptyText: string;
  /** False when the list of active items can't be read. */
  canEdit?: boolean;
}

function SetEditorInner({
  legend,
  hint,
  held,
  active,
  onSave,
  saveLabel,
  emptyText,
  canEdit = true,
}: SetEditorProps) {
  const { can } = useAuth();
  const manage = can("staff:manage") && canEdit;
  const current = useMemo(() => held.map((h) => h.id).sort(), [held]);
  const [value, setValue] = useState<string[]>(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  if (!manage) {
    return (
      <div>
        <h3 className="text-sm font-semibold">{legend}</h3>
        <p className="mt-1 text-sm text-ink-2">{held.length ? held.map((h) => h.name).join(", ") : emptyText}</p>
      </div>
    );
  }

  const activeIds = new Set((active ?? []).map((a) => a.id));
  const items = [
    ...(active ?? []).map((a) => ({ id: a.id, label: a.name })),
    ...held
      .filter((h) => active && !activeIds.has(h.id))
      .map((h) => ({ id: h.id, label: h.name, note: "Deactivated: can be removed, not added back", disabled: !value.includes(h.id) })),
  ];
  const dirty = JSON.stringify([...value].sort()) !== JSON.stringify(current);

  return (
    <div className="space-y-2">
      <FormError error={error} />
      {!active ? (
        <LoadingBlock className="py-4" />
      ) : (
        <CheckList legend={legend} hint={hint} items={items} value={value} onChange={setValue} empty={emptyText} disabled={busy} />
      )}
      <div className="flex justify-end gap-2">
        {dirty && (
          <Button variant="ghost" size="sm" onClick={() => setValue(current)} disabled={busy}>
            Undo changes
          </Button>
        )}
        <Button
          size="sm"
          variant="primary"
          loading={busy}
          disabled={!dirty}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await onSave(value);
            } catch (e) {
              setError(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          {saveLabel}
        </Button>
      </div>
    </div>
  );
}

function PracticeDepartments({ staff }: { staff: Staff }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const departments = useDepartments();
  return (
    <SetEditor
      canEdit={can("departments:read")}
      legend="Practice departments"
      hint={PRACTICE_DEPT_HINT}
      held={(staff.doctor?.departments ?? []).map((d) => ({ id: d.id, name: d.name }))}
      active={departments.data?.map((d) => ({ id: d.id, name: d.name }))}
      emptyText="No practice departments. The doctor can't have schedule blocks until one is added."
      saveLabel="Save departments"
      onSave={async (ids) => {
        try {
          await api.put(`/staff/${staff.id}/departments`, { department_ids: ids });
          toast.success("Practice departments saved");
        } finally {
          invalidateStaff(qc);
        }
      }}
    />
  );
}

function Specializations({ staff }: { staff: Staff }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const specializations = useSpecializations();
  return (
    <SetEditor
      canEdit={can("departments:read")}
      legend="Specializations"
      held={staff.doctor?.specializations ?? []}
      active={specializations.data?.map((s) => ({ id: s.id, name: s.name }))}
      emptyText="No specializations."
      saveLabel="Save specializations"
      onSave={async (ids) => {
        try {
          await api.put(`/staff/${staff.id}/specializations`, { specialization_ids: ids });
          toast.success("Specializations saved");
        } finally {
          invalidateStaff(qc);
        }
      }}
    />
  );
}
