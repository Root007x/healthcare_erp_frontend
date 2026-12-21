"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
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
import { TwoFactorSection } from "./TwoFactorSection";
import Box from "@mui/material/Box";
import LogoutRounded from "@mui/icons-material/LogoutRounded";

export function AccountPage() {
  const { user } = useAuth();
  if (!user) return <LoadingBlock label="Loading your account" />;
  return (
    <Box sx={{ maxWidth: "768px" }}>
      <PageHeader title="My account" description="Your sign-in details and what your roles let you do." />
      <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
        <Details />
        <NameForm />
        <PasswordForm />
        <TwoFactorSection />
        <SignOutEverywhere />
        <Permissions />
      </Box>
    </Box>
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
                <Box component="span" sx={{ color: "text.muted" }}>
                  No roles yet. An administrator assigns them.
                </Box>
              ),
          },
          { label: "Account created", value: <DateTimeText iso={user.created_at} /> },
          {
            label: "Linked staff record",
            wide: true,
            value: staff ? (
              <Box
                component="span"
                sx={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", columnGap: 1.5, rowGap: 0.5 }}
              >
                <Box component="span" sx={{ fontWeight: 500 }}>
                  {staff.full_name}
                </Box>
                <Ident>{staff.employee_number}</Ident>
                <Box component="span" sx={{ color: "text.secondary" }}>
                  {[staffTypeLabel[staff.staff_type], staff.designation, staff.department?.name]
                    .filter(Boolean)
                    .join(" · ")}
                </Box>
                {!staff.is_active && <ActiveStatusMark active={false} />}
              </Box>
            ) : (
              <Box component="span" sx={{ color: "text.muted" }}>
                No staff record linked
              </Box>
            ),
          },
        ]}
      />
      <Box component="p" sx={{ mt: 2, fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
        Roles and whether the account is active are changed only by an administrator.
      </Box>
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
    <Section
      title="Your name"
      description="Shown to colleagues and in the audit log. Leave it empty to show your email instead."
    >
      <Box component="form" onSubmit={submit} noValidate sx={{ "& > :not(:last-child)": { mb: 1.5 } }}>
        <FormError message={top} />
        <Field label="Full name" htmlFor="account-name" error={errors.full_name?.message} optional>
          <Input
            {...fieldAria("account-name", errors.full_name?.message)}
            {...register("full_name")}
            autoComplete="name"
            maxLength={255}
            sx={{ maxWidth: "448px" }}
          />
        </Field>
        <FormActions sx={{ justifyContent: "flex-start" }}>
          <Button type="submit" variant="primary" loading={update.isPending} disabled={!isDirty}>
            Save name
          </Button>
        </FormActions>
      </Box>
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
      <Box component="form" onSubmit={submit} noValidate sx={{ "& > :not(:last-child)": { mb: 1.5 } }}>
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
            sx={{ maxWidth: "448px" }}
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
            sx={{ maxWidth: "448px" }}
          />
        </Field>
        <Field label="Repeat the new password" htmlFor="pw-confirm" error={errors.confirm?.message} required>
          <Input
            type="password"
            {...fieldAria("pw-confirm", errors.confirm?.message)}
            {...register("confirm")}
            autoComplete="new-password"
            maxLength={128}
            sx={{ maxWidth: "448px" }}
          />
        </Field>
        <FormActions sx={{ justifyContent: "flex-start" }}>
          <Button type="submit" variant="primary" loading={change.isPending} disabled={cooldown.left > 0}>
            Change password
          </Button>
        </FormActions>
      </Box>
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
      <Button
        variant="quiet-danger"
        icon={<LogoutRounded sx={{ fontSize: 16 }} aria-hidden />}
        onClick={() => setOpen(true)}
      >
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
        <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
          Your account has no permissions yet.
        </Box>
      ) : (
        <Box
          component="ul"
          sx={{
            "& > :not(:last-child)": { borderBottom: 1, borderColor: "divider" },
            borderTop: 1,
            borderBottom: 1,
            borderColor: "divider",
          }}
        >
          {areas.map((area) => {
            const codes = groups.get(area) ?? [];
            return (
              <li key={area}>
                <Box
                  component="details"
                  sx={{ "&[open] .when-closed": { display: "none" }, "&:not([open]) .when-open": { display: "none" } }}
                >
                  <Box
                    component="summary"
                    sx={{
                      display: "flex",
                      cursor: "pointer",
                      listStyle: "none",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 1.5,
                      py: 1.25,
                      typography: "body2",
                      "&::-webkit-details-marker": { display: "none" },
                    }}
                  >
                    <Box component="span" sx={{ fontWeight: 500, color: "text.primary" }}>
                      {areaLabel[area] ?? humanize(area)}
                    </Box>
                    <Box component="span" sx={{ display: "flex", alignItems: "center", gap: 1, color: "text.muted" }}>
                      <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
                        {codes.length}
                      </Box>
                      <Box component="span" className="when-closed" sx={{ typography: "caption" }}>
                        Show
                      </Box>
                      <Box component="span" className="when-open" sx={{ typography: "caption" }}>
                        Hide
                      </Box>
                    </Box>
                  </Box>
                  <Box component="ul" sx={{ "& > :not(:last-child)": { mb: 0.75 }, pb: 1.5, pl: 1.5 }}>
                    {codes.map((code) => (
                      <Box
                        component="li"
                        key={code}
                        sx={{
                          display: "flex",
                          flexWrap: "wrap",
                          alignItems: "baseline",
                          columnGap: 1.5,
                          fontSize: "0.875rem",
                          lineHeight: "1.3rem",
                        }}
                      >
                        <Box component="span" sx={{ color: "text.primary" }}>
                          {permissionMeaning[code] ?? humanize(code)}
                        </Box>
                        <Ident sx={{ fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>{code}</Ident>
                      </Box>
                    ))}
                  </Box>
                </Box>
              </li>
            );
          })}
        </Box>
      )}
    </Section>
  );
}
