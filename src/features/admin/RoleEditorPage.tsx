"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/api/client";
import { usePermissionList, useRoles } from "@/api/lookups";
import type { Permission, Role } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  ErrorNotice,
  Field,
  FormActions,
  FormError,
  Input,
  LoadingBlock,
  Notice,
  PageHeader,
  Section,
  Textarea,
  WithReason,
  fieldAria,
} from "@/components/ui";
import { ROLE_NAME, serverFormError } from "@/lib/forms";
import { humanize } from "@/lib/labels";
import { adminKeys, escalationReason, missingPermissions } from "./api";
import Box from "@mui/material/Box";

export function RoleEditorPage() {
  return (
    <Guard all={["roles:read"]}>
      <RoleEditor />
    </Guard>
  );
}

function RoleEditor() {
  const { roleId } = useParams<{ roleId: string }>();
  const isNew = roleId === "new";
  const { can } = useAuth();
  const roles = useRoles();
  const perms = usePermissionList();

  if (isNew && !can("roles:manage")) {
    return <EmptyState title="You can't create roles">Creating roles needs the roles:manage permission.</EmptyState>;
  }
  if (roles.error) return <ErrorNotice error={roles.error} onRetry={() => roles.refetch()} />;
  if (perms.error) return <ErrorNotice error={perms.error} onRetry={() => perms.refetch()} />;
  if (!roles.data || !perms.data) return <LoadingBlock label="Loading the role" />;

  const role = isNew ? undefined : roles.data.find((r) => r.id === roleId);
  if (!isNew && !role && roles.isFetching) return <LoadingBlock label="Loading the role" />;
  if (!isNew && !role) {
    return (
      <EmptyState title="Role not found" action={<Button onClick={() => roles.refetch()}>Reload</Button>}>
        It may have been deleted.
      </EmptyState>
    );
  }
  return <RoleForm key={role?.id ?? "new"} role={role} permissionList={perms.data} />;
}

const schema = z.object({
  name: z
    .string()
    .trim()
    .regex(ROLE_NAME, "2 to 50 characters: lowercase letters, digits and _, starting with a letter (like front_desk)."),
  description: z
    .string()
    .trim()
    .max(255, "Keep it under 255 characters.")
    .transform((v) => (v === "" ? null : v)),
  permissions: z.array(z.string()),
});
type In = z.input<typeof schema>;
type Out = z.output<typeof schema>;

function RoleForm({ role, permissionList }: { role?: Role; permissionList: Permission[] }) {
  const router = useRouter();
  const qc = useQueryClient();
  const { can, permissions: mine, refreshMe } = useAuth();
  const [topError, setTopError] = useState<unknown>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  // Grant only what you hold; a role granting anything you lack can't be edited by you.
  const lacking = useMemo(() => (role ? missingPermissions(role.permissions, mine) : []), [role, mine]);
  const readOnlyReason = !can("roles:manage")
    ? "Changing roles needs the roles:manage permission."
    : role?.is_system
      ? "This is a system role. It can't be renamed, edited or deleted."
      : escalationReason(lacking);
  const readOnly = !!readOnlyReason;

  const defaults: In = {
    name: role?.name ?? "",
    description: role?.description ?? "",
    permissions: role ? [...role.permissions].sort() : [],
  };
  const {
    register,
    handleSubmit,
    setError,
    control,
    setValue,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<In, unknown, Out>({ resolver: zodResolver(schema), defaultValues: defaults });
  const selected = useWatch({ control, name: "permissions" });

  useEffect(() => {
    if (role)
      reset({ name: role.name, description: role.description ?? "", permissions: [...role.permissions].sort() });
  }, [role, reset]);

  const groups = useMemo(() => {
    const map = new Map<string, Permission[]>();
    // Include codes the role holds that the permission list doesn't (renamed or removed).
    const known = new Set(permissionList.map((p) => p.code));
    const all = [
      ...permissionList,
      ...(role?.permissions ?? []).filter((c) => !known.has(c)).map((c) => ({ code: c, description: "" })),
    ];
    for (const p of all) {
      const g = p.code.split(":")[0];
      if (!map.has(g)) map.set(g, []);
      map.get(g)!.push(p);
    }
    return [...map].sort(([a], [b]) => a.localeCompare(b));
  }, [permissionList, role]);

  const toggle = (code: string, on: boolean) =>
    setValue("permissions", on ? [...selected, code] : selected.filter((c) => c !== code), { shouldDirty: true });

  const onSubmit = async (v: Out) => {
    setTopError(null);
    try {
      if (!role) {
        const created = await api.post<Role>("/roles", {
          name: v.name,
          description: v.description ?? undefined,
          permissions: v.permissions,
        });
        qc.setQueryData<Role[]>(adminKeys.roles, (old) => (old ? [...old, created] : old));
        void qc.invalidateQueries({ queryKey: adminKeys.roles });
        toast.success(`Role ${created.name} created`);
        router.replace(`/admin/roles/${created.id}`);
        return;
      }
      const patch: Record<string, unknown> = {};
      if (v.name !== role.name) patch.name = v.name;
      if (v.description !== (role.description ?? null)) patch.description = v.description;
      const permsChanged = JSON.stringify([...v.permissions].sort()) !== JSON.stringify([...role.permissions].sort());
      if (Object.keys(patch).length) await api.patch<Role>(`/roles/${role.id}`, patch);
      if (permsChanged) await api.put<Role>(`/roles/${role.id}/permissions`, { permissions: v.permissions });
      await qc.invalidateQueries({ queryKey: adminKeys.roles });
      // The role may be one of your own.
      refreshMe();
      toast.success("Role saved");
    } catch (err) {
      void qc.invalidateQueries({ queryKey: adminKeys.roles });
      setTopError(serverFormError(err, setError, ["name", "description", "permissions"]));
    }
  };

  return (
    <>
      <PageHeader
        back={{ href: "/admin/roles", label: "Roles" }}
        title={role ? role.name : "New role"}
        description={
          role
            ? `${role.permissions.length} permissions. Changes apply to everyone with this role from their next request.`
            : "Name the role after the job, then tick what it may do. You can only tick permissions you hold yourself."
        }
        actions={
          role &&
          can("roles:manage") &&
          !role.is_system && (
            <WithReason reason={readOnlyReason}>
              <Button variant="quiet-danger" onClick={() => setDeleteOpen(true)} disabled={readOnly}>
                Delete role
              </Button>
            </WithReason>
          )
        }
      />

      {role && readOnlyReason && (
        <Notice tone={role.is_system ? "info" : "caution"} sx={{ mb: 2.5 }} title="Read only">
          {readOnlyReason}
        </Notice>
      )}

      <Box
        component="form"
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        sx={{ maxWidth: "896px", "& > :not(:last-child)": { mb: 2.5 } }}
      >
        <FormError error={topError} />
        <Section title="Name and description">
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
            <Field
              label="Name"
              htmlFor="role-name"
              error={errors.name?.message}
              hint="Lowercase letters, digits and _, like front_desk."
              required
            >
              <Input
                {...fieldAria("role-name", errors.name?.message, true)}
                sx={{ fontFamily: "'Roboto Mono', ui-monospace, SFMono-Regular, monospace" }}
                maxLength={50}
                autoComplete="off"
                disabled={readOnly}
                autoFocus={!role}
                {...register("name")}
              />
            </Field>
            <Field
              label="Description"
              htmlFor="role-description"
              error={errors.description?.message}
              optional
              sx={{ gridColumn: { sm: "span 2 / span 2" } }}
            >
              <Textarea
                {...fieldAria("role-description", errors.description?.message)}
                rows={2}
                maxLength={255}
                disabled={readOnly}
                {...register("description")}
              />
            </Field>
          </Box>
        </Section>

        <Section
          title="Permissions"
          description={`${selected.length} selected. Permissions you don't hold can't be granted.`}
        >
          <Box
            sx={{
              display: "grid",
              columnGap: 4,
              rowGap: 2.5,
              gridTemplateColumns: { md: "repeat(2, minmax(0, 1fr))" },
            }}
          >
            {groups.map(([group, list]) => (
              <fieldset key={group} disabled={readOnly}>
                <Box
                  component="legend"
                  sx={{
                    mb: 1,
                    borderBottom: 1,
                    borderColor: "divider",
                    pb: 0.5,
                    fontSize: "0.875rem",
                    lineHeight: "1.3rem",
                    fontWeight: 500,
                    color: "text.primary",
                    width: "100%",
                  }}
                >
                  {humanize(group)}
                </Box>
                <Box sx={{ "& > :not(:last-child)": { mb: 1.25 } }}>
                  {list.map((p) => {
                    const held = mine.has(p.code);
                    return (
                      <Checkbox
                        key={p.code}
                        // What it lets a person do comes first; the code is the detail under it.
                        label={
                          p.description || (
                            <Box component="span" sx={{ typography: "mono" }}>
                              {p.code}
                            </Box>
                          )
                        }
                        hint={
                          <>
                            {p.description && (
                              <Box component="span" sx={{ typography: "mono" }}>
                                {p.code}
                              </Box>
                            )}
                            {!held && !readOnly && (
                              <Box component="span" sx={{ display: "block", color: "warning.main" }}>
                                You don&apos;t have this permission, so you can&apos;t grant or remove it.
                              </Box>
                            )}
                          </>
                        }
                        checked={selected.includes(p.code)}
                        disabled={readOnly || !held}
                        onChange={(e) => toggle(p.code, e.target.checked)}
                      />
                    );
                  })}
                </Box>
              </fieldset>
            ))}
          </Box>
        </Section>

        {!readOnly && (
          <FormActions>
            <Button variant="ghost" onClick={() => router.push("/admin/roles")} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={isSubmitting} disabled={!!role && !isDirty}>
              {role ? "Save role" : "Create role"}
            </Button>
          </FormActions>
        )}
      </Box>

      {role && (
        <ConfirmDialog
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          title={`Delete the role ${role.name}?`}
          confirmLabel="Delete role"
          tone="danger"
          onConfirm={async () => {
            try {
              await api.delete(`/roles/${role.id}`);
            } finally {
              void qc.invalidateQueries({ queryKey: adminKeys.roles });
            }
            toast.success("Role deleted");
            router.replace("/admin/roles");
          }}
        >
          <p>A role can only be deleted while no account has it. Remove it from every account first.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
