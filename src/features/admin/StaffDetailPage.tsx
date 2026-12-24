"use client";

import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/api/client";
import { useAllUsers, useDepartments, useRoles, useSpecializations } from "@/api/lookups";
import type { Staff, User } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  ActiveStatusMark,
  Button,
  ButtonLink,
  ConfirmDialog,
  DateInput,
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
  TextLink,
  WithReason,
  fieldAria,
} from "@/components/ui";
import { appointmentKeys, useAppointments } from "@/features/appointments/api";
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
import { UserStatusMark } from "./UsersPage";
import Box from "@mui/material/Box";
import ScheduleRounded from "@mui/icons-material/ScheduleRounded";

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
  const { can, doctorId, user: me } = useAuth();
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
      // Guide 3.12: deactivating also deactivates the linked login.
      if (staff.user_id) void qc.invalidateQueries({ queryKey: adminKeys.users });
    }
    toast.success(
      is_active
        ? "Staff record reactivated"
        : staff.user_id
          ? "Staff record and login deactivated"
          : "Staff record deactivated",
    );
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
            <ActiveStatusMark active={staff.is_active} />
          </>
        }
        actions={
          <>
            {canSeeSchedule && (
              <ButtonLink href={`/doctors/${staff.id}/schedule`} icon={<ScheduleRounded sx={{ fontSize: 16 }} />}>
                Schedule and leave
              </ButtonLink>
            )}
            {manage && !editing && <Button onClick={() => setEditing(true)}>Edit details</Button>}
            {manage &&
              (staff.is_active ? (
                <Button
                  variant="quiet-danger"
                  onClick={() => setConfirm("deactivate")}
                  disabledReason={
                    staff.user_id && staff.user_id === me?.id
                      ? "This is your own record: someone else has to deactivate it."
                      : null
                  }
                >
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
        <Notice tone="caution" sx={{ mb: 2.5 }} title="This staff record is inactive">
          {isDoctor
            ? "The doctor can't be booked, and their linked account no longer acts as the doctor."
            : "It no longer appears in pickers."}
        </Notice>
      )}

      <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: { lg: "repeat(2, minmax(0, 1fr))" } }}>
        <Section title="Details">
          {editing ? (
            <DetailsForm staff={staff} onDone={() => setEditing(false)} />
          ) : (
            <KeyValues
              items={[
                { label: "Type", value: staffTypeLabel[staff.staff_type] },
                {
                  label: "Employment",
                  value: staff.employment_type ? employmentTypeLabel[staff.employment_type] : null,
                },
                { label: "Designation", value: staff.designation },
                { label: "Joined on", value: staff.hire_date ? <DayText day={staff.hire_date} /> : null },
                { label: "Phone", value: staff.phone },
                {
                  label: "Email",
                  value: staff.email ? (
                    <Box component="span" sx={{ wordBreak: "break-all" }}>
                      {staff.email}
                    </Box>
                  ) : null,
                },
                { label: "Administrative department", value: staff.department?.name, wide: true },
              ]}
            />
          )}
        </Section>

        <LinkedAccount staff={staff} />

        {isDoctor && <DoctorProfileSection staff={staff} />}
      </Box>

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
        {staff.user_id && (
          <Box component="p" sx={{ mt: 1 }}>
            Their login is deactivated too and signed out everywhere, so they can&apos;t sign in. That also needs
            permission to manage users, and every permission the login holds.
          </Box>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === "reactivate"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Reactivate ${staff.full_name}?`}
        confirmLabel="Reactivate"
        onConfirm={() => setActive(true)}
      >
        <p>
          {isDoctor
            ? "The doctor can be booked again, and their linked account acts as the doctor again."
            : "They appear in pickers again."}
        </p>
        {staff.user_id && (
          <Box component="p" sx={{ mt: 1 }}>
            Their login stays off. Turn it back on under Users if they should sign in again.
          </Box>
        )}
      </ConfirmDialog>
    </>
  );
}

/* --------------------------------------------------------------- details */

const detailsSchema = z.object(staffBaseShape);
type DetailsIn = z.input<typeof detailsSchema>;
type DetailsOut = z.output<typeof detailsSchema>;
const DETAIL_FIELDS = [
  "full_name",
  "employment_type",
  "designation",
  "phone",
  "email",
  "department_id",
  "hire_date",
] as const;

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
    hire_date: staff.hire_date,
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
      hire_date: staff.hire_date ?? "",
    },
  });

  const deptOptions = useMemo(() => {
    const list = (departments.data ?? []).map((d) => ({ id: d.id, label: `${d.name} (${d.code})` }));
    if (staff.department && !list.some((d) => d.id === staff.department!.id)) {
      list.unshift({ id: staff.department.id, label: `${staff.department.name} (inactive)` });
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
    <Box component="form" onSubmit={handleSubmit(onSubmit)} noValidate sx={{ "& > :not(:last-child)": { mb: 2 } }}>
      <FormError error={topError} />
      <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
        Type:{" "}
        <Box component="span" sx={{ fontWeight: 500, color: "text.primary" }}>
          {staffTypeLabel[staff.staff_type]}
        </Box>
        . The type can&apos;t be changed.
      </Box>
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
        <Field
          label="Full name"
          htmlFor="sd-full_name"
          error={e.full_name?.message}
          required
          sx={{ gridColumn: { sm: "span 2 / span 2" } }}
        >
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
          <Input
            {...fieldAria("sd-designation", e.designation?.message)}
            maxLength={100}
            {...register("designation")}
          />
        </Field>
        <Field label="Phone" htmlFor="sd-phone" error={e.phone?.message} optional>
          <Input {...fieldAria("sd-phone", e.phone?.message)} type="tel" maxLength={30} {...register("phone")} />
        </Field>
        <Field label="Email" htmlFor="sd-email" error={e.email?.message} optional>
          <Input {...fieldAria("sd-email", e.email?.message)} type="email" {...register("email")} />
        </Field>
        <Field label="Joined on" htmlFor="sd-joined" error={e.hire_date?.message} optional>
          <DateInput {...fieldAria("sd-joined", e.hire_date?.message)} {...register("hire_date")} />
        </Field>
        <Field
          label="Administrative department"
          htmlFor="sd-dept"
          error={e.department_id?.message}
          hint={ADMIN_DEPT_HINT}
          optional
          sx={{ gridColumn: { sm: "span 2 / span 2" } }}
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
      </Box>
      <FormActions>
        <Button variant="ghost" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={isSubmitting} disabled={!isDirty}>
          Save details
        </Button>
      </FormActions>
    </Box>
  );
}

/* -------------------------------------------------------- linked account */

const DOCTOR_LINK_PERMS = ["schedules:read", "appointments:read", "appointments:manage", "payouts:read"];
const IN_CONSULTATION_REASON =
  "This doctor has a patient in consultation, so the link can't change. Complete that appointment first.";

function LinkedAccount({ staff }: { staff: Staff }) {
  const qc = useQueryClient();
  const { can, user: me, permissions } = useAuth();
  const manage = can("staff:manage");
  const users = useAllUsers();
  const { data: roles } = useRoles();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [unlinkOpen, setUnlinkOpen] = useState(false);

  const linked: (Pick<User, "id" | "full_name" | "email"> & Partial<User>) | null = useMemo(() => {
    if (!staff.user_id) return null;
    const fromList = users.data?.find((u) => u.id === staff.user_id);
    if (fromList) return fromList;
    // Not in the list (yet, or no users:read): the staff record has only the account's id.
    return { id: staff.user_id, full_name: null, email: "" };
  }, [staff.user_id, users.data]);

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
  // Guide 3.12, 11.5: a doctor's link can't change while they have a patient in
  // consultation (409), even one left open from an earlier day. Same query as the queue board.
  const openVisits = useAppointments(
    { doctor_id: staff.id, status: "in_consultation", limit: 20 },
    { enabled: isDoctor && manage && !doctorReason },
  );
  const openVisit = openVisits.data?.items[0] ?? null;
  const consultReason = openVisit ? IN_CONSULTATION_REASON : null;
  const changeReason = doctorReason ?? consultReason ?? escalationReason(linkedMissing);
  const linkReason = doctorReason ?? consultReason;

  const unlink = async () => {
    try {
      await api.put(`/staff/${staff.id}/account`, { user_id: null });
    } finally {
      invalidateStaff(qc);
      void qc.invalidateQueries({ queryKey: appointmentKeys.lists() });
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
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: 1.5,
          }}
        >
          <Box sx={{ minWidth: "0px" }}>
            <Box component="p" sx={{ fontWeight: 500 }}>
              {can("users:read") ? (
                <TextLink href={`/admin/users/${linked.id}`}>
                  {linked.full_name || linked.email || "Linked account"}
                </TextLink>
              ) : (
                linked.full_name || linked.email || "Linked account"
              )}
            </Box>
            {linked.email && (
              <Box
                component="p"
                sx={{ wordBreak: "break-all", fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}
              >
                {linked.email}
              </Box>
            )}
            {linked.is_active !== undefined && linked.email_verified !== undefined && (
              <Box sx={{ mt: 0.5 }}>
                <UserStatusMark user={{ is_active: linked.is_active, email_verified: linked.email_verified }} />
              </Box>
            )}
          </Box>
          {manage && !isOwn && (
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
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
            </Box>
          )}
        </Box>
      ) : (
        <Box
          sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 1.5 }}
        >
          <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
            No account is linked.
          </Box>
          {manage && (
            <WithReason reason={linkReason}>
              <Button variant="primary" onClick={() => setPickerOpen(true)} disabled={!!linkReason}>
                Link account
              </Button>
            </WithReason>
          )}
        </Box>
      )}
      {isOwn && (
        <Box component="p" sx={{ mt: 1.5, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
          This is your own account. Nobody links or unlinks their own account.
        </Box>
      )}
      {manage && !isOwn && !doctorReason && openVisit && (
        <Box component="p" sx={{ mt: 1.5, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
          {IN_CONSULTATION_REASON}{" "}
          <TextLink href={`/appointments/${openVisit.id}`}>Open the appointment</TextLink>
        </Box>
      )}
      {manage && !isOwn && isDoctor && !doctorReason && openVisits.isError && (
        // Can't tell: state the rule, and the server's 409 still says it if it applies.
        <Box component="p" sx={{ mt: 1.5, fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
          The link can&apos;t change while this doctor has a patient in consultation. Complete that appointment first.
        </Box>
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
      .filter(
        (u) => !needle || (u.full_name ?? "").toLowerCase().includes(needle) || u.email.toLowerCase().includes(needle),
      )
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
      // A 409 may mean the doctor now has a patient in consultation: refresh that reason.
      void qc.invalidateQueries({ queryKey: appointmentKeys.lists() });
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
      <Box sx={{ "& > :not(:last-child)": { mb: 1.5 } }}>
        <FormError error={error} />
        {!can("users:read") ? (
          <Notice tone="caution">Choosing an account needs the users:read permission.</Notice>
        ) : usersError ? (
          <ErrorNotice error={usersError} compact />
        ) : !users || allStaff.isPending ? (
          <LoadingBlock label="Loading accounts" sx={{ py: 3 }} />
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
              <Box component="p" sx={{ py: 2, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
                No account can be linked. Invite one from Accounts first, or unlink it from the other staff record.
              </Box>
            ) : (
              <fieldset>
                <Box
                  component="legend"
                  sx={{
                    position: "absolute",
                    width: "1px",
                    height: "1px",
                    p: 0,
                    m: "-1px",
                    overflow: "hidden",
                    clip: "rect(0, 0, 0, 0)",
                    whiteSpace: "nowrap",
                    border: 0,
                  }}
                >
                  Account
                </Box>
                <Box
                  component="ul"
                  sx={{
                    maxHeight: "320px",
                    "& > :not(:last-child)": { borderBottom: 1, borderColor: "divider" },
                    overflowY: "auto",
                  }}
                >
                  {candidates.map(({ user: u, missing }) => {
                    const reason = escalationReason(missing);
                    const id = `link-${u.id}`;
                    return (
                      <Box
                        component="li"
                        key={u.id}
                        sx={{ display: "flex", alignItems: "flex-start", gap: 1.25, py: 1.25 }}
                      >
                        <Box
                          component="input"
                          type="radio"
                          id={id}
                          name="link-account"
                          value={u.id}
                          checked={choice === u.id}
                          disabled={!!reason}
                          onChange={() => setChoice(u.id)}
                          sx={{
                            mt: 0.5,
                            width: "16px",
                            height: "16px",
                            accentColor: "var(--mui-palette-primary-main)",
                          }}
                          aria-describedby={reason ? `${id}-why` : undefined}
                        />
                        <Box
                          component="label"
                          htmlFor={id}
                          sx={{ minWidth: "0px", flex: 1, fontSize: "0.875rem", lineHeight: "1.3rem" }}
                        >
                          <Box component="span" sx={{ fontWeight: 500 }}>
                            {u.full_name || u.email}
                          </Box>
                          <Box
                            component="span"
                            sx={{ display: "block", wordBreak: "break-all", color: "text.secondary" }}
                          >
                            {u.email}
                          </Box>
                          <Box
                            component="span"
                            sx={{ display: "block", fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}
                          >
                            {u.roles.length ? u.roles.map((r) => r.name).join(", ") : "No role"}
                            {!u.email_verified && ", invitation pending"}
                          </Box>
                          {reason && (
                            <Box
                              component="span"
                              id={`${id}-why`}
                              sx={{
                                display: "block",
                                fontSize: "0.78rem",
                                lineHeight: "1.1rem",
                                color: "warning.main",
                              }}
                            >
                              {reason}
                            </Box>
                          )}
                        </Box>
                      </Box>
                    );
                  })}
                </Box>
              </fieldset>
            )}
          </>
        )}
      </Box>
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
      <Section title="Doctor profile" sx={{ gridColumn: { lg: "span 2 / span 2" } }}>
        <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
          No doctor profile was returned for this record.
        </Box>
      </Section>
    );
  }
  return (
    <>
      <Section
        title="Doctor profile"
        actions={
          manage &&
          !editing && (
            <Button size="sm" onClick={() => setEditing(true)}>
              Edit profile
            </Button>
          )
        }
      >
        {editing ? (
          <ProfileForm staff={staff} onDone={() => setEditing(false)} />
        ) : (
          <KeyValues
            columns={1}
            items={[
              { label: "Medical registration number", value: <Ident copy>{doctor.medical_registration_number}</Ident> },
              { label: "Qualifications", value: doctor.qualifications },
              {
                label: "Biography",
                value: doctor.bio ? (
                  <Box component="span" sx={{ whiteSpace: "pre-line" }}>
                    {doctor.bio}
                  </Box>
                ) : null,
              },
            ]}
          />
        )}
      </Section>
      <Section title="Where and what they practise">
        <Box sx={{ "& > :not(:last-child)": { mb: 3 } }}>
          <PracticeDepartments staff={staff} />
          <Specializations staff={staff} />
        </Box>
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
      {
        medical_registration_number: doctor.medical_registration_number,
        qualifications: doctor.qualifications,
        bio: doctor.bio,
      },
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
    <Box component="form" onSubmit={handleSubmit(onSubmit)} noValidate sx={{ "& > :not(:last-child)": { mb: 2 } }}>
      <FormError error={topError} />
      <Field
        label="Medical registration number"
        htmlFor="dp-mrn"
        error={e.medical_registration_number?.message}
        hint={<MedRegHint />}
        required
      >
        <Input
          {...fieldAria("dp-mrn", e.medical_registration_number?.message, true)}
          sx={{ fontFamily: "'Roboto Mono', ui-monospace, SFMono-Regular, monospace", textTransform: "uppercase" }}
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
    </Box>
  );
}

/** Edits a complete set (PUT), offering only active items; inactive ones already held can be removed. */
function SetEditor(props: SetEditorProps) {
  // Remount when the saved set changes so the checkboxes start from it.
  const key = props.held
    .map((h) => h.id)
    .sort()
    .join(",");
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

function SetEditorInner({ legend, hint, held, active, onSave, saveLabel, emptyText, canEdit = true }: SetEditorProps) {
  const { can } = useAuth();
  const manage = can("staff:manage") && canEdit;
  const current = useMemo(() => held.map((h) => h.id).sort(), [held]);
  const [value, setValue] = useState<string[]>(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  if (!manage) {
    return (
      <div>
        <Box component="h3" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500 }}>
          {legend}
        </Box>
        <Box component="p" sx={{ mt: 0.5, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
          {held.length ? held.map((h) => h.name).join(", ") : emptyText}
        </Box>
      </div>
    );
  }

  const activeIds = new Set((active ?? []).map((a) => a.id));
  const items = [
    ...(active ?? []).map((a) => ({ id: a.id, label: a.name })),
    ...held
      .filter((h) => active && !activeIds.has(h.id))
      .map((h) => ({
        id: h.id,
        label: h.name,
        note: "Inactive: can be removed, not added back",
        disabled: !value.includes(h.id),
      })),
  ];
  const dirty = JSON.stringify([...value].sort()) !== JSON.stringify(current);

  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 1 } }}>
      <FormError error={error} />
      {!active ? (
        <LoadingBlock sx={{ py: 2 }} />
      ) : (
        <CheckList
          legend={legend}
          hint={hint}
          items={items}
          value={value}
          onChange={setValue}
          empty={emptyText}
          disabled={busy}
        />
      )}
      <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1 }}>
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
      </Box>
    </Box>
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
