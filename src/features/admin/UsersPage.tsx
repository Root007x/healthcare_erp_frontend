"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import { useAllUsers, useRoles } from "@/api/lookups";
import type { Role, User } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  Checkbox,
  DateTimeText,
  Dialog,
  EmptyState,
  ErrorNotice,
  Field,
  FormError,
  Input,
  LoadingBlock,
  Notice,
  PageHeader,
  SearchInput,
  Select,
  StatusMark,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Toolbar,
  fieldAria,
  type Tone,
} from "@/components/ui";
import { lostWriteError } from "@/lib/lostWrite";
import { serverFormError } from "@/lib/forms";
import { useSearchParamState } from "@/lib/hooks";
import Box from "@mui/material/Box";
import { adminKeys, missingPermissions, sortRoles, userStatus, userStatusLabel, type UserStatus } from "./api";
import PersonAddRounded from "@mui/icons-material/PersonAddRounded";

export function UsersPage() {
  return (
    <Guard all={["users:read"]}>
      <Users />
    </Guard>
  );
}

const statusTone: Record<UserStatus, Tone> = { active: "scrub", pending: "caution", inactive: "muted" };

export function UserStatusMark({ user }: { user: Pick<User, "is_active" | "email_verified"> }) {
  const s = userStatus(user);
  return <StatusMark tone={statusTone[s]}>{userStatusLabel[s]}</StatusMark>;
}

function Users() {
  const router = useRouter();
  const { can, user: me } = useAuth();
  const { data: users, error, isPending, refetch, isFetching } = useAllUsers();
  const { data: roles } = useRoles();
  const [q, setQ] = useState("");
  const [status, setStatus] = useSearchParamState("status");
  const [roleId, setRoleId] = useSearchParamState("role");
  const [sort, setSort] = useSearchParamState("sort", "name");
  const [inviteOpen, setInviteOpen] = useState(false);

  // Role filter options: from GET /roles when readable, otherwise from the accounts themselves.
  const roleOptions = useMemo(() => {
    if (roles) return sortRoles(roles).map((r) => ({ id: r.id, name: r.name }));
    const seen = new Map<string, string>();
    users?.forEach((u) => u.roles.forEach((r) => seen.set(r.id, r.name)));
    return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [roles, users]);

  const rows = useMemo(() => {
    if (!users) return [];
    const needle = q.trim().toLowerCase();
    const filtered = users.filter((u) => {
      if (needle && !(u.full_name ?? "").toLowerCase().includes(needle) && !u.email.toLowerCase().includes(needle)) {
        return false;
      }
      if (status && userStatus(u) !== status) return false;
      if (roleId === "none" ? u.roles.length > 0 : roleId && !u.roles.some((r) => r.id === roleId)) return false;
      return true;
    });
    const byName = (a: User, b: User) =>
      (a.full_name || a.email).localeCompare(b.full_name || b.email, undefined, { sensitivity: "base" });
    return filtered.sort((a, b) =>
      sort === "newest"
        ? b.created_at.localeCompare(a.created_at)
        : sort === "oldest"
          ? a.created_at.localeCompare(b.created_at)
          : byName(a, b),
    );
  }, [users, q, status, roleId, sort]);

  const counts = useMemo(() => {
    const c = { active: 0, pending: 0, inactive: 0 };
    users?.forEach((u) => c[userStatus(u)]++);
    return c;
  }, [users]);

  return (
    <>
      <PageHeader
        title="Accounts"
        description="Everyone who can sign in. Accounts are never deleted: deactivate one to stop it signing in."
        meta={
          users && (
            <>
              <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
                {counts.active} active
              </Box>
              <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
                {counts.pending} waiting to accept an invitation
              </Box>
              <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
                {counts.inactive} inactive
              </Box>
            </>
          )
        }
        actions={
          can("users:manage") && (
            <Button
              variant="primary"
              icon={<PersonAddRounded sx={{ fontSize: 16 }} />}
              onClick={() => setInviteOpen(true)}
            >
              Invite
            </Button>
          )
        }
      />

      <Toolbar>
        <SearchInput
          label="Search accounts"
          value={q}
          onChange={setQ}
          placeholder="Name or email"
          sx={{ width: "100%", maxWidth: "384px" }}
        />
        <Box sx={{ width: "192px" }}>
          <Box
            component="label"
            htmlFor="user-status"
            sx={{ mb: 0.75, display: "block", fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500 }}
          >
            Status
          </Box>
          <Select id="user-status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Any status</option>
            <option value="active">Active</option>
            <option value="pending">Invitation pending</option>
            <option value="inactive">Inactive</option>
          </Select>
        </Box>
        <Box sx={{ width: "208px" }}>
          <Box
            component="label"
            htmlFor="user-role"
            sx={{ mb: 0.75, display: "block", fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500 }}
          >
            Role
          </Box>
          <Select id="user-role" value={roleId} onChange={(e) => setRoleId(e.target.value)}>
            <option value="">Any role</option>
            <option value="none">No role</option>
            {roleOptions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </Box>
        <Box sx={{ width: "176px" }}>
          <Box
            component="label"
            htmlFor="user-sort"
            sx={{ mb: 0.75, display: "block", fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500 }}
          >
            Order
          </Box>
          <Select id="user-sort" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="name">By name</option>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </Select>
        </Box>
      </Toolbar>

      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Loading accounts" />
      ) : rows.length === 0 ? (
        <EmptyState title={users.length === 0 ? "No accounts yet" : "No account matches these filters"}>
          {users.length === 0
            ? "Invite the first member of staff."
            : "Clear the search or choose another status or role."}
        </EmptyState>
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          <Table>
            <THead>
              <tr>
                <TH>Name</TH>
                <TH>Email</TH>
                <TH>Roles</TH>
                <TH>Status</TH>
                <TH>Two-factor</TH>
                <TH>Created</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map((u) => (
                <TR key={u.id} muted={!u.is_active} onClick={() => router.push(`/admin/users/${u.id}`)}>
                  <TD sx={{ fontWeight: 500 }}>
                    <Box
                      component={Link}
                      href={`/admin/users/${u.id}`}
                      sx={{ "&:hover": { textDecoration: "underline" } }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {u.full_name || (
                        <Box component="span" sx={{ fontWeight: 400, fontStyle: "italic", color: "text.muted" }}>
                          No name given
                        </Box>
                      )}
                    </Box>
                    {u.id === me?.id && (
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
                        (you)
                      </Box>
                    )}
                  </TD>
                  <TD sx={{ wordBreak: "break-all" }}>{u.email}</TD>
                  <TD>
                    {u.roles.length ? (
                      u.roles.map((r) => r.name).join(", ")
                    ) : (
                      <Box component="span" sx={{ color: "text.muted" }}>
                        No role
                      </Box>
                    )}
                  </TD>
                  <TD>
                    <UserStatusMark user={u} />
                  </TD>
                  <TD>
                    {u.two_factor_enabled ? (
                      "On"
                    ) : (
                      <Box component="span" sx={{ color: "text.muted" }}>
                        Off
                      </Box>
                    )}
                  </TD>
                  <TD>
                    <DateTimeText iso={u.created_at} />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Box
            component="p"
            sx={{
              pt: 1.5,
              fontSize: "0.875rem",
              lineHeight: "1.3rem",
              color: "text.secondary",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {rows.length} of {users.length} accounts
          </Box>
        </Box>
      )}

      {can("users:manage") && (
        <InviteDialog
          open={inviteOpen}
          onOpenChange={setInviteOpen}
          roles={roles}
          onInvited={(u) => router.push(`/admin/users/${u.id}`)}
        />
      )}
    </>
  );
}

/* ---------------------------------------------------------------- invite */

const inviteSchema = z.object({
  email: z.string().trim().min(1, "Enter an email address.").email("Enter a valid email address."),
  full_name: z
    .string()
    .trim()
    .max(255, "Keep it under 255 characters.")
    .transform((v) => (v === "" ? null : v)),
  role_ids: z.array(z.string()),
});
type InviteIn = z.input<typeof inviteSchema>;
type InviteOut = z.output<typeof inviteSchema>;

function InviteDialog({
  open,
  onOpenChange,
  roles,
  onInvited,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  roles: Role[] | undefined;
  onInvited: (u: User) => void;
}) {
  const qc = useQueryClient();
  const { permissions, can } = useAuth();
  const [topError, setTopError] = useState<unknown>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    control,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<InviteIn, unknown, InviteOut>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { email: "", full_name: "", role_ids: [] },
  });
  const selected = useWatch({ control, name: "role_ids" });

  // Escalation (guide 5.3): offer only roles whose permissions you hold yourself.
  const { offered, withheld } = useMemo(() => {
    const sorted = sortRoles(roles ?? []);
    const ok: Role[] = [];
    const no: Role[] = [];
    sorted.forEach((r) => (missingPermissions(r.permissions, permissions).length ? no : ok).push(r));
    return { offered: ok, withheld: no };
  }, [roles, permissions]);

  const close = (o: boolean) => {
    if (!o) {
      reset();
      setTopError(null);
    }
    onOpenChange(o);
  };

  const onSubmit = async (v: InviteOut) => {
    setTopError(null);
    try {
      const created = await api.post<User>("/users", {
        email: v.email,
        full_name: v.full_name ?? undefined,
        role_ids: v.role_ids,
      });
      void qc.invalidateQueries({ queryKey: adminKeys.users });
      toast.success(`Invitation sent to ${created.email}`);
      close(false);
      onInvited(created);
    } catch (err) {
      if (isApiError(err) && err.status === 409) {
        setError("email", { type: "server", message: err.detail });
        return;
      }
      if (isApiError(err) && err.networkError) {
        void qc.invalidateQueries({ queryKey: adminKeys.users });
        setTopError(await lostWriteError(qc, "The account list"));
        return;
      }
      setTopError(serverFormError(err, setError, ["email", "full_name", "role_ids"]));
    }
  };

  const toggle = (id: string, on: boolean) =>
    setValue("role_ids", on ? [...selected, id] : selected.filter((x) => x !== id), { shouldDirty: true });

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title="Invite a member of staff"
      description="They get an email with a link to set their password. Until they do, the account shows as invitation pending."
      dismissable={!isSubmitting}
      footer={
        <>
          <Button variant="ghost" onClick={() => close(false)} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="invite-form" loading={isSubmitting}>
            Invite
          </Button>
        </>
      }
    >
      <Box
        component="form"
        id="invite-form"
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        sx={{ "& > :not(:last-child)": { mb: 2 } }}
      >
        <FormError error={topError} />
        <Field label="Email" htmlFor="invite-email" error={errors.email?.message} required>
          <Input
            {...fieldAria("invite-email", errors.email?.message)}
            type="email"
            autoComplete="off"
            autoFocus
            {...register("email")}
          />
        </Field>
        <Field label="Full name" htmlFor="invite-name" error={errors.full_name?.message} optional>
          <Input
            {...fieldAria("invite-name", errors.full_name?.message)}
            maxLength={255}
            autoComplete="off"
            {...register("full_name")}
          />
        </Field>
        <fieldset>
          <Box component="legend" sx={{ mb: 0.75, fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500 }}>
            Roles
          </Box>
          {!can("roles:read") ? (
            <Notice tone="caution">
              Roles can&apos;t be listed without the roles:read permission. The account will be invited without a role;
              someone who can see roles can assign them afterwards.
            </Notice>
          ) : !roles ? (
            <LoadingBlock label="Loading roles" sx={{ py: 2 }} />
          ) : (
            <Box sx={{ "& > :not(:last-child)": { mb: 1.25 } }}>
              {offered.length === 0 && (
                <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
                  There are no roles you can assign.
                </Box>
              )}
              {offered.map((r) => (
                <Checkbox
                  key={r.id}
                  label={r.name}
                  hint={r.description ?? undefined}
                  checked={selected.includes(r.id)}
                  onChange={(e) => toggle(r.id, e.target.checked)}
                />
              ))}
              {withheld.length > 0 && (
                <Box component="p" sx={{ pt: 0.5, fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
                  Not offered, because they grant permissions you don&apos;t have:{" "}
                  {withheld.map((r) => r.name).join(", ")}.
                </Box>
              )}
              {errors.role_ids?.message && (
                <Box
                  component="p"
                  sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "error.main" }}
                  role="alert"
                >
                  {errors.role_ids.message}
                </Box>
              )}
            </Box>
          )}
        </fieldset>
      </Box>
    </Dialog>
  );
}
