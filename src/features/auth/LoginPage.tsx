"use client";

import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, hasSession, isApiError } from "@/api/client";
import type { CurrentUser, Staff } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { STAFF_ME_KEY } from "@/auth/keys";
import { RecoveryCodesView, dropRecoveryCodes, handedOverRecoveryCodes } from "@/auth/RecoveryCodes";
import { homeFor } from "@/components/shell/nav";
import { config } from "@/config";
import { Button, Field, FormError, Input, Notice, TextLink, fieldAria } from "@/components/ui";
import { useCooldown } from "@/lib/hooks";
import { safeNext } from "@/lib/url";
import { AuthFrame } from "./AuthFrame";

/** Read in event handlers only. */
const now = () => Date.now();

/** Guide 3.1: kept in memory only, never past this page. */
interface PendingCode {
  challenge: string;
  /** When the server stops accepting it (`expires_in` from now). */
  expiresAt: number;
  /** A try whose answer was lost may have used the sign-in up. */
  maybeUsed: boolean;
}

export function LoginPage() {
  const { signIn, finishSignIn } = useAuth();
  const qc = useQueryClient();
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PendingCode | null>(null);
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState(false);
  // Just turned two-factor login on in My account (guide 3.1): save the codes first.
  const [newCodes, setNewCodes] = useState(handedOverRecoveryCodes);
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
      const challenge = await signIn(email.trim(), password);
      if (challenge) {
        // A few seconds early: the server counts from before its answer arrived.
        setPending({ challenge: challenge.challenge, expiresAt: now() + (challenge.expires_in - 5) * 1000, maybeUsed: false });
        setPassword("");
        setCode("");
        setRecovery(false);
        return;
      }
      await afterSignIn();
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

  const submitCode = async (e: FormEvent) => {
    e.preventDefault();
    if (!pending) return;
    const value = code.trim();
    if (!value) {
      setError(recovery ? "Enter one of your recovery codes." : "Enter the 6-digit code from your app.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await finishSignIn(pending.challenge, value);
      setPending(null);
      await afterSignIn();
    } catch (err) {
      if (isApiError(err) && err.status === 429) {
        cooldown.start(err.retryAfter);
        setError(err.detail);
      } else if (isApiError(err) && err.status === 401 && (now() >= pending.expiresAt || pending.maybeUsed)) {
        // The sign-in ran out (5 minutes), or an earlier try whose answer was lost used it up:
        // start again from the password.
        setPending(null);
        setError(err.detail);
      } else {
        if (isApiError(err) && err.networkError) setPending({ ...pending, maybeUsed: true });
        setError(isApiError(err) ? err.detail : "Couldn't sign in. Try again.");
        setCode("");
      }
    } finally {
      setBusy(false);
    }
  };

  const afterSignIn = async () => {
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
  };

  if (newCodes) {
    return (
      <AuthFrame title="Save your recovery codes" intro="Two-factor login is on.">
        <Stack spacing={2}>
          <Notice tone="calm" title="You were signed out everywhere">
            Save these codes, then sign in again. Wait for the app&apos;s next code: each code works once, including
            the one you just typed.
          </Notice>
          <RecoveryCodesView
            codes={newCodes}
            doneLabel="I've saved them"
            onDone={() => {
              dropRecoveryCodes();
              setNewCodes(null);
            }}
          />
        </Stack>
      </AuthFrame>
    );
  }

  if (pending) {
    return (
      <AuthFrame
        title="Two-factor login"
        intro={
          recovery
            ? "Enter one of the recovery codes you saved when you set up two-factor login. Each works once."
            : "Enter the 6-digit code from your authenticator app."
        }
      >
        <Stack component="form" onSubmit={submitCode} noValidate spacing={2}>
          <FormError message={error} />
          <Field label={recovery ? "Recovery code" : "Code"} htmlFor="code">
            <Input
              {...fieldAria("code")}
              key={recovery ? "recovery" : "totp"}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="one-time-code"
              inputMode={recovery ? "text" : "numeric"}
              spellCheck={false}
              autoFocus
              maxLength={recovery ? 20 : 7}
              sx={{ fontFamily: "'Roboto Mono', ui-monospace, SFMono-Regular, monospace", letterSpacing: "0.1em" }}
            />
          </Field>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            sx={{ width: "100%" }}
            loading={busy}
            disabled={cooldown.left > 0}
          >
            {cooldown.left > 0 ? `Try again in ${cooldown.left} s` : "Sign in"}
          </Button>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2 }}>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setRecovery((r) => !r);
                setCode("");
                setError(null);
              }}
            >
              {recovery ? "Use the app's code" : "Use a recovery code"}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setPending(null);
                setError(null);
              }}
            >
              Start again
            </Button>
          </Box>
        </Stack>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame title="Sign in" intro="Use the email address your invitation was sent to.">
      <Stack component="form" onSubmit={submit} noValidate spacing={2}>
        {flash === "password-changed" && (
          <Notice tone="calm" title="Password changed">
            You were signed out everywhere. Sign in with your new password.
          </Notice>
        )}
        {flash === "two-factor-on" && (
          <Notice tone="calm" title="Two-factor login is on">
            You were signed out everywhere. Sign in, then enter the app&apos;s next code.
          </Notice>
        )}
        {flash === "two-factor-off" && (
          <Notice tone="calm" title="Two-factor login is off">
            You were signed out everywhere. Sign in with your password.
          </Notice>
        )}
        {flash === "password-set" && (
          <Notice tone="calm" title="Password set">
            Sign in with your email address and the password you just chose.
          </Notice>
        )}
        <FormError message={error} />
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
        <Button type="submit" variant="primary" size="lg" sx={{ width: "100%" }} loading={busy} disabled={cooldown.left > 0}>
          Sign in
        </Button>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <TextLink href="/forgot-password" sx={{ fontWeight: 500, typography: "body2" }}>
            Forgot password
          </TextLink>
          {config.publicRegistration && (
            <TextLink href="/register" sx={{ fontWeight: 500, typography: "body2" }}>
              Create an account
            </TextLink>
          )}
        </Box>
      </Stack>
    </AuthFrame>
  );
}
