"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { LogOut } from "lucide-react";
import { isApiError } from "@/api/client";
import { clearSession } from "@/api/session";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  ConfirmDialog,
  DateTimeText,
  Field,
  FormActions,
  FormError,
  Ident,
  Input,
  KeyValues,
  LoadingBlock,
  PageHeader,
  Section,
  ActiveStatusMark,
  StatusMark,
  fieldAria,
} from "@/components/ui";
import { applyServerErrors } from "@/lib/forms";
import { useCooldown } from "@/lib/hooks";
import { areaLabel, humanize, permissionMeaning, staffTypeLabel } from "@/lib/labels";
import { useChangePassword, useLogoutEverywhere, useUpdateMyName } from "./api";

export function AccountPage() {
  const { user } = useAuth();
  if (!user) return <LoadingBlock label="Loading your account" />;
  return (
    <div className="max-w-3xl">
      <PageHeader title="My account" description="Your sign-in details and what your roles let you do." />
      <div className="space-y-5">
        <Details />
        <NameForm />
        <PasswordForm />
        <SignOutEverywhere />
        <Permissions />
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- details */

function Details() {
  const { user, staff } = useAuth();
  if (!user) return null;
  return (
    <Section title="Your details">
      <KeyValues
        items={[
          { label: "Email", value: user.email },
          {
            label: "Email verified",
            value: user.email_verified ? (
              <StatusMark tone="scrub">Verified</StatusMark>
            ) : (
              <StatusMark tone="caution">Not verified</StatusMark>
            ),
          },
          {
            label: "Roles",
            value:
              user.roles.length > 0 ? (
                user.roles.map((r) => r.name).join(", ")
              ) : (
                <span className="text-ink-3">No roles yet. An administrator assigns them.</span>
              ),
          },
          { label: "Account created", value: <DateTimeText iso={user.created_at} /> },
          {
            label: "Linked staff record",
            wide: true,
            value: staff ? (
              <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-medium">{staff.full_name}</span>
                <Ident>{staff.employee_number}</Ident>
                <span className="text-ink-2">
                  {[staffTypeLabel[staff.staff_type], staff.designation, staff.department?.name]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                {!staff.is_active && <ActiveStatusMark active={false} />}
              </span>
            ) : (
              <span className="text-ink-3">No staff record linked</span>
            ),
          },
        ]}
      />
      <p className="mt-4 text-xs text-ink-3">Roles and whether the account is active are changed only by an administrator.</p>
    </Section>
  );
}

/* ------------------------------------------------------------------- name */

const nameSchema = z.object({
  full_name: z.string().trim().max(255, "Keep it under 255 characters."),
});
type NameInput = z.input<typeof nameSchema>;
type NameOutput = z.output<typeof nameSchema>;

function NameForm() {
  const { user, refreshMe } = useAuth();
  const update = useUpdateMyName();
  const [top, setTop] = useState<string | null>(null);
  const form = useForm<NameInput, unknown, NameOutput>({
    resolver: zodResolver(nameSchema),
    defaultValues: { full_name: user?.full_name ?? "" },
  });
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isDirty },
  } = form;

  const submit = handleSubmit(async (values) => {
    setTop(null);
    const next = values.full_name === "" ? null : values.full_name;
    try {
      await update.mutateAsync(next);
      refreshMe();
      reset({ full_name: next ?? "" });
      toast(next ? "Name saved" : "Name cleared");
    } catch (e) {
      setTop(applyServerErrors(e, setError, ["full_name"]));
    }
  });

  return (
    <Section title="Your name" description="Shown to colleagues and in the audit log. Leave it empty to show your email instead.">
      <form onSubmit={submit} noValidate className="space-y-3">
        <FormError message={top} />
        <Field label="Full name" htmlFor="account-name" error={errors.full_name?.message} optional>
          <Input
            {...fieldAria("account-name", errors.full_name?.message)}
            {...register("full_name")}
            autoComplete="name"
            maxLength={255}
            className="max-w-md"
          />
        </Field>
        <FormActions className="justify-start">
          <Button type="submit" variant="primary" loading={update.isPending} disabled={!isDirty}>
            Save name
          </Button>
        </FormActions>
      </form>
    </Section>
  );
}

/* --------------------------------------------------------------- password */

const passwordSchema = z
  .object({
    current_password: z.string().min(1, "Enter your current password.").max(128, "At most 128 characters."),
    new_password: z.string().min(8, "Use at least 8 characters.").max(128, "Use at most 128 characters."),
    confirm: z.string(),
  })
  .refine((v) => v.new_password === v.confirm, {
    path: ["confirm"],
    message: "The two new passwords don't match.",
  });
type PasswordInput = z.input<typeof passwordSchema>;

function PasswordForm() {
  const router = useRouter();
  const change = useChangePassword();
  const cooldown = useCooldown();
  const [top, setTop] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<PasswordInput>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { current_password: "", new_password: "", confirm: "" },
  });

  const submit = handleSubmit(async (values) => {
    setTop(null);
    try {
      await change.mutateAsync({ current_password: values.current_password, new_password: values.new_password });
      // 204: every session has ended, this one included.
      clearSession();
      router.replace("/login?message=password-changed");
    } catch (e) {
      if (isApiError(e) && e.status === 429) {
        cooldown.start(e.retryAfter);
        return;
      }
      if (isApiError(e) && e.status === 400) {
        setError("current_password", { type: "server", message: e.detail });
        return;
      }
      setTop(applyServerErrors(e, setError, ["current_password", "new_password"]));
    }
  });

  return (
    <Section
      title="Change password"
      description="Changing it signs you out everywhere, this browser included. You then sign in with the new one."
    >
      <form onSubmit={submit} noValidate className="space-y-3">
        {cooldown.left > 0 ? (
          <FormError message={`Too many attempts. Try again in ${cooldown.left} seconds.`} />
        ) : (
          <FormError message={top} />
        )}
        <Field label="Current password" htmlFor="pw-current" error={errors.current_password?.message} required>
          <Input
            type="password"
            {...fieldAria("pw-current", errors.current_password?.message)}
            {...register("current_password")}
            autoComplete="current-password"
            maxLength={128}
            className="max-w-md"
          />
        </Field>
        <Field
          label="New password"
          htmlFor="pw-new"
          error={errors.new_password?.message}
          hint="8 to 128 characters."
          required
        >
          <Input
            type="password"
            {...fieldAria("pw-new", errors.new_password?.message, true)}
            {...register("new_password")}
            autoComplete="new-password"
            maxLength={128}
            className="max-w-md"
          />
        </Field>
        <Field label="Repeat the new password" htmlFor="pw-confirm" error={errors.confirm?.message} required>
          <Input
            type="password"
            {...fieldAria("pw-confirm", errors.confirm?.message)}
            {...register("confirm")}
            autoComplete="new-password"
            maxLength={128}
            className="max-w-md"
          />
        </Field>
        <FormActions className="justify-start">
          <Button type="submit" variant="primary" loading={change.isPending} disabled={cooldown.left > 0}>
            Change password
          </Button>
        </FormActions>
      </form>
    </Section>
  );
}

/* --------------------------------------------------------- sign out all */

function SignOutEverywhere() {
  const router = useRouter();
  const logoutAll = useLogoutEverywhere();
  const [open, setOpen] = useState(false);
  return (
    <Section
      title="Sign out everywhere"
      description="Ends every session of your account on every device, this one included. Use it if you signed in on a shared computer or lost a phone."
    >
      <Button variant="quiet-danger" icon={<LogOut className="size-4" aria-hidden />} onClick={() => setOpen(true)}>
        Sign out everywhere
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Sign out everywhere?"
        confirmLabel="Sign out everywhere"
        tone="danger"
        onConfirm={async () => {
          await logoutAll.mutateAsync();
          clearSession();
          router.replace("/login");
        }}
      >
        <p>Every browser and device signed in to your account will need to sign in again, including this one.</p>
      </ConfirmDialog>
    </Section>
  );
}

/* ------------------------------------------------------------ permissions */

const AREA_ORDER = Object.keys(areaLabel);

function Permissions() {
  const { user } = useAuth();
  if (!user) return null;
  const groups = new Map<string, string[]>();
  for (const code of user.permissions) {
    const area = code.split(":")[0] ?? code;
    groups.set(area, [...(groups.get(area) ?? []), code]);
  }
  const areas = [...groups.keys()].sort((a, b) => {
    const ia = AREA_ORDER.indexOf(a);
    const ib = AREA_ORDER.indexOf(b);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.localeCompare(b);
  });

  return (
    <Section
      title="What you can do"
      description={`${user.permissions.length} ${user.permissions.length === 1 ? "permission" : "permissions"} from your roles, grouped by area. Ask an administrator if something you need is missing.`}
    >
      {areas.length === 0 ? (
        <p className="text-sm text-ink-3">Your account has no permissions yet.</p>
      ) : (
        <ul className="divide-y divide-rule border-y border-rule">
          {areas.map((area) => {
            const codes = groups.get(area) ?? [];
            return (
              <li key={area}>
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-2.5 text-sm [&::-webkit-details-marker]:hidden">
                    <span className="font-medium text-ink">{areaLabel[area] ?? humanize(area)}</span>
                    <span className="flex items-center gap-2 text-ink-3">
                      <span className="tabular">{codes.length}</span>
                      <span className="text-xs group-open:hidden">Show</span>
                      <span className="hidden text-xs group-open:inline">Hide</span>
                    </span>
                  </summary>
                  <ul className="space-y-1.5 pb-3 pl-3">
                    {codes.map((code) => (
                      <li key={code} className="flex flex-wrap items-baseline gap-x-3 text-sm">
                        <span className="text-ink">{permissionMeaning[code] ?? humanize(code)}</span>
                        <Ident className="text-xs text-ink-3">{code}</Ident>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
