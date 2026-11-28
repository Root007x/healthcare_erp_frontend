"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/api/client";
import { useRoles } from "@/api/lookups";
import type { Role, User } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  Checkbox,
  ConfirmDialog,
  DateTimeText,
  ErrorNotice,
  Field,
  FormError,
  Input,
  KeyValues,
  LoadingBlock,
  Notice,
  PageHeader,
  Section,
  WithReason,
  fieldAria,
} from "@/components/ui";
import { serverFormError } from "@/lib/forms";
import {
  adminKeys,
  escalationReason,
  missingPermissions,
  permissionsOfRoles,
  sortRoles,
  useUser,
  userStatus,
} from "./api";
import { UserStatusMark } from "./UsersPage";

export function UserDetailPage() {
  return (
    <Guard all={["users:read"]}>
      <UserDetail />
    </Guard>
  );
}

function UserDetail() {
  const { userId } = useParams<{ userId: string }>();
  const { data: user, error, refetch } = useUser(userId);
  const { data: roles, error: rolesError } = useRoles();
  const { user: me, permissions, can } = useAuth();

  const isSelf = !!user && me?.id === user.id;

  // Escalation (guide 5.3): managing an account needs every permission it holds.
  const missing = useMemo(() => {
    if (!user || !roles) return [];
    return missingPermissions(
      permissionsOfRoles(
        user.roles.map((r) => r.id),
        roles,
      ),
      permissions,
    );
  }, [user, roles, permissions]);
  const manageReason = escalationReason(missing);

  if (error) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!user) return <LoadingBlock label="Opening the account" />;

  const canManage = can("users:manage");

  return (
    <>
      <PageHeader
        back={{ href: "/admin/users", label: "Accounts" }}
        title={user.full_name || user.email}
        meta={
          <>
            <UserStatusMark user={user} />
            <span className="break-all">{user.email}</span>
            {isSelf && <span className="text-ink-3">This is your account</span>}
          </>
        }
        actions={canManage && <AccountActions user={user} isSelf={isSelf} manageReason={manageReason} />}
      />

      {canManage && manageReason && !isSelf && (
        <Notice tone="caution" className="mb-5" title="You can view this account but not manage it">
          {manageReason}
        </Notice>
      )}
      {rolesError && <ErrorNotice error={rolesError} className="mb-5" compact />}

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Details">
          <KeyValues
            columns={1}
            items={[
              { label: "Email", value: <span className="break-all">{user.email}</span> },
              { label: "Created", value: <DateTimeText iso={user.created_at} /> },
              {
                label: "Email confirmed",
                value: user.email_verified ? "Yes" : "Not yet: the invitation hasn't been accepted",
              },
            ]}
          />
          {canManage && (
            <div className="mt-5 border-t border-rule pt-4">
              <NameForm user={user} reason={isSelf ? null : manageReason} />
            </div>
          )}
          {isSelf && (
            <p className="mt-4 text-sm text-ink-2">
              To change your password or sign yourself out everywhere, use{" "}
              <Link href="/account" className="font-semibold text-scrub hover:underline">
                My account
              </Link>
              .
            </p>
          )}
        </Section>

        <Section
          title="Roles"
          description={
            isSelf
              ? "Nobody changes their own roles. Another administrator can do it for you."
              : "Roles give the account its permissions. Changes apply from the account's next request."
          }
        >
          {canManage && !isSelf && roles ? (
            <RolesEditor key={user.roles.map((r) => r.id).sort().join(",")} user={user} roles={roles} reason={manageReason} />
          ) : (
            <RolesReadOnly user={user} roles={roles} />
          )}
        </Section>
      </div>
    </>
  );
}

/* --------------------------------------------------------------- actions */

function AccountActions({ user, isSelf, manageReason }: { user: User; isSelf: boolean; manageReason: string | null }) {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState<null | "deactivate" | "reactivate" | "revoke">(null);
  const [resending, setResending] = useState(false);
  const [resendError, setResendError] = useState<unknown>(null);
  const pending = userStatus(user) === "pending";

  const refresh = (next?: User) => {
    if (next) qc.setQueryData(adminKeys.user(user.id), next);
    void qc.invalidateQueries({ queryKey: adminKeys.users });
  };

  const resend = async () => {
    setResending(true);
    setResendError(null);
    try {
      const res = await api.post<{ detail?: string } | undefined>(`/users/${user.id}/invitation`);
      toast.success(res?.detail || `Invitation sent again to ${user.email}`);
      refresh();
    } catch (e) {
      setResendError(e);
      refresh();
    } finally {
      setResending(false);
    }
  };

  return (
    <>
      {pending && !isSelf && (
        <WithReason reason={manageReason}>
          <Button onClick={resend} loading={resending} disabled={!!manageReason}>
            Send invitation again
          </Button>
        </WithReason>
      )}
      {!isSelf && user.is_active && (
        <WithReason reason={manageReason}>
          <Button onClick={() => setConfirm("revoke")} disabled={!!manageReason}>
            Sign out everywhere
          </Button>
        </WithReason>
      )}
      {/* Nobody changes their own is_active (guide 5.3): no control on your own account. */}
      {!isSelf &&
        (user.is_active ? (
          <WithReason reason={manageReason}>
            <Button variant="quiet-danger" onClick={() => setConfirm("deactivate")} disabled={!!manageReason}>
              Deactivate account
            </Button>
          </WithReason>
        ) : (
          <WithReason reason={manageReason}>
            <Button variant="primary" onClick={() => setConfirm("reactivate")} disabled={!!manageReason}>
              Reactivate account
            </Button>
          </WithReason>
        ))}

      {resendError ? (
        <div className="basis-full">
          <ErrorNotice error={resendError} compact />
        </div>
      ) : null}

      <ConfirmDialog
        open={confirm === "deactivate"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Deactivate ${user.full_name || user.email}?`}
        confirmLabel="Deactivate account"
        tone="danger"
        onConfirm={async () => {
          const next = await api.patch<User>(`/users/${user.id}`, { is_active: false });
          refresh(next);
          toast.success("Account deactivated");
        }}
      >
        <p>They are signed out at once and can&apos;t sign in until the account is reactivated. Their records stay as they are.</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === "reactivate"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Reactivate ${user.full_name || user.email}?`}
        confirmLabel="Reactivate account"
        onConfirm={async () => {
          const next = await api.patch<User>(`/users/${user.id}`, { is_active: true });
          refresh(next);
          toast.success("Account reactivated");
        }}
      >
        <p>They can sign in again with their existing password and roles.</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === "revoke"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Sign this account out everywhere?"
        confirmLabel="Sign out everywhere"
        tone="danger"
        onConfirm={async () => {
          await api.post(`/users/${user.id}/sessions/revoke`);
          toast.success("Signed out everywhere");
        }}
      >
        <p>
          Every device signed in as {user.full_name || user.email} is signed out, for example after a lost phone. They can
          sign in again with their password.
        </p>
      </ConfirmDialog>
    </>
  );
}

/* ------------------------------------------------------------------ name */

const nameSchema = z.object({
  full_name: z
    .string()
    .trim()
    .max(255, "Keep it under 255 characters.")
    .transform((v) => (v === "" ? null : v)),
});

function NameForm({ user, reason }: { user: User; reason: string | null }) {
  const qc = useQueryClient();
  const [topError, setTopError] = useState<unknown>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<z.input<typeof nameSchema>, unknown, z.output<typeof nameSchema>>({
    resolver: zodResolver(nameSchema),
    defaultValues: { full_name: user.full_name ?? "" },
  });
  useEffect(() => reset({ full_name: user.full_name ?? "" }), [user.full_name, reset]);

  return (
    <form
      noValidate
      onSubmit={handleSubmit(async (v) => {
        setTopError(null);
        if (v.full_name === (user.full_name ?? null)) return;
        try {
          const next = await api.patch<User>(`/users/${user.id}`, { full_name: v.full_name });
          qc.setQueryData(adminKeys.user(user.id), next);
          void qc.invalidateQueries({ queryKey: adminKeys.users });
          toast.success("Name saved");
        } catch (err) {
          setTopError(serverFormError(err, setError, ["full_name"]));
        }
      })}
      className="space-y-3"
    >
      <FormError error={topError} />
      <Field label="Full name" htmlFor="user-full-name" error={errors.full_name?.message} hint="As colleagues will see it." optional>
        <Input
          {...fieldAria("user-full-name", errors.full_name?.message, true)}
          maxLength={255}
          disabled={!!reason}
          {...register("full_name")}
        />
      </Field>
      <div className="flex justify-end">
        <WithReason reason={reason}>
          <Button type="submit" loading={isSubmitting} disabled={!isDirty || !!reason}>
            Save name
          </Button>
        </WithReason>
      </div>
    </form>
  );
}

/* ----------------------------------------------------------------- roles */

function RolesReadOnly({ user, roles }: { user: User; roles: Role[] | undefined }) {
  if (user.roles.length === 0) return <p className="text-sm text-ink-2">No roles. The account can sign in but do nothing else.</p>;
  return (
    <ul className="divide-y divide-rule">
      {user.roles.map((r) => {
        const full = roles?.find((x) => x.id === r.id);
        return (
          <li key={r.id} className="py-2">
            <p className="font-semibold">{r.name}</p>
            {full?.description && <p className="text-sm text-ink-2">{full.description}</p>}
          </li>
        );
      })}
    </ul>
  );
}

function RolesEditor({ user, roles, reason }: { user: User; roles: Role[]; reason: string | null }) {
  const qc = useQueryClient();
  const { permissions } = useAuth();
  const current = useMemo(() => user.roles.map((r) => r.id).sort(), [user.roles]);
  const [selected, setSelected] = useState<string[]>(current);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const dirty = JSON.stringify([...selected].sort()) !== JSON.stringify(current);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const next = await api.put<User | undefined>(`/users/${user.id}/roles`, { role_ids: selected });
      if (next && typeof next === "object" && "roles" in next) qc.setQueryData(adminKeys.user(user.id), next);
      void qc.invalidateQueries({ queryKey: adminKeys.users });
      toast.success("Roles saved");
    } catch (e) {
      setError(e);
      void qc.invalidateQueries({ queryKey: adminKeys.user(user.id) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <FormError error={error} />
      <fieldset disabled={!!reason || saving} className="space-y-2.5">
        <legend className="sr-only">Roles for this account</legend>
        {sortRoles(roles).map((r) => {
          // Assigning or removing a role needs every permission it grants.
          const lacking = missingPermissions(r.permissions, permissions);
          const blocked = lacking.length > 0;
          return (
            <Checkbox
              key={r.id}
              label={r.name}
              hint={
                blocked
                  ? `You can't assign or remove this role. It grants permissions you don't have: ${lacking.join(", ")}`
                  : (r.description ?? undefined)
              }
              checked={selected.includes(r.id)}
              disabled={blocked}
              onChange={(e) =>
                setSelected((s) => (e.target.checked ? [...s, r.id] : s.filter((x) => x !== r.id)))
              }
            />
          );
        })}
      </fieldset>
      <div className="flex items-center justify-end gap-2">
        {dirty && (
          <Button variant="ghost" onClick={() => setSelected(current)} disabled={saving}>
            Undo changes
          </Button>
        )}
        <WithReason reason={reason}>
          <Button variant="primary" onClick={save} loading={saving} disabled={!dirty || !!reason}>
            Save roles
          </Button>
        </WithReason>
      </div>
    </div>
  );
}
