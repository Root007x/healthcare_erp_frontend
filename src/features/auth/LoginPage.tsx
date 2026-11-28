"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, hasSession, isApiError } from "@/api/client";
import type { CurrentUser, Staff } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { STAFF_ME_KEY } from "@/auth/keys";
import { homeFor } from "@/components/shell/nav";
import { config } from "@/config";
import { Button, Field, Input, Notice, fieldAria } from "@/components/ui";
import { useCooldown } from "@/lib/hooks";
import { safeNext } from "@/lib/url";
import { AuthFrame } from "./AuthFrame";

export function LoginPage() {
  const { signIn } = useAuth();
  const qc = useQueryClient();
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cooldown = useCooldown();
  const flash = params.get("message");

  // Already signed in (another tab, or a reload): skip the form.
  useEffect(() => {
    if (hasSession()) router.replace(safeNext(params.get("next")) ?? "/");
  }, [router, params]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
      const me = qc.getQueryData<CurrentUser>(["auth", "me"]);
      let staff: Staff | null = null;
      try {
        staff = await qc.fetchQuery({ queryKey: STAFF_ME_KEY, queryFn: () => api.get<Staff>("/staff/me") });
      } catch {
        staff = null;
        qc.setQueryData(STAFF_ME_KEY, null);
      }
      const next = safeNext(params.get("next"));
      if (next) {
        router.replace(next);
        return;
      }
      const perms = new Set(me?.permissions ?? []);
      const isDoctor = !!staff && staff.staff_type === "doctor" && staff.is_active;
      router.replace(
        homeFor(
          (...p) => p.every((x) => perms.has(x)),
          (...p) => p.some((x) => perms.has(x)),
          isDoctor,
        ),
      );
    } catch (err) {
      if (isApiError(err) && err.status === 429) {
        cooldown.start(err.retryAfter);
        setError(null);
      } else {
        // Shown as the API words it; no hints about which part was wrong (guide 3.1).
        setError(isApiError(err) ? err.detail : "Couldn't sign in. Try again.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthFrame title="Sign in" intro="Use the email address your invitation was sent to.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {flash === "password-changed" && (
          <Notice tone="calm" title="Password changed">
            You were signed out everywhere. Sign in with your new password.
          </Notice>
        )}
        {flash === "password-set" && (
          <Notice tone="calm" title="Password set">
            Sign in with your email address and the password you just chose.
          </Notice>
        )}
        {error && (
          <div role="alert" className="rounded-md border border-alert/30 bg-alert-soft px-3 py-2 text-sm font-medium">
            {error}
          </div>
        )}
        {cooldown.left > 0 && (
          <Notice tone="caution" title="Too many attempts">
            Try again in {cooldown.left} seconds.
          </Notice>
        )}
        <Field label="Email" htmlFor="email">
          <Input
            {...fieldAria("email")}
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoFocus
            maxLength={320}
          />
        </Field>
        <Field label="Password" htmlFor="password">
          <Input
            {...fieldAria("password")}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            maxLength={128}
          />
        </Field>
        <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy} disabled={cooldown.left > 0}>
          Sign in
        </Button>
        <div className="flex items-center justify-between text-sm">
          <Link href="/forgot-password" className="font-semibold text-scrub hover:underline">
            Forgot password
          </Link>
          {config.publicRegistration && (
            <Link href="/register" className="font-semibold text-scrub hover:underline">
              Create an account
            </Link>
          )}
        </div>
      </form>
    </AuthFrame>
  );
}
