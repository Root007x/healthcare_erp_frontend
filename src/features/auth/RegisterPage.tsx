"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, isApiError } from "@/api/client";
import { config } from "@/config";
import { Button, Field, Input, Notice, fieldAria } from "@/components/ui";
import { useCooldown } from "@/lib/hooks";
import { AuthFrame } from "./AuthFrame";

/** Public sign-up (guide 3.1): exists only when the backend enables it. */
export function RegisterPage() {
  const router = useRouter();
  const [step, setStep] = useState<"form" | "code">("form");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cooldown = useCooldown();

  if (!config.publicRegistration) {
    return (
      <AuthFrame title="Sign-up is closed">
        <p className="text-ink-2">Staff accounts are created by invitation. Ask an administrator to invite you.</p>
        <Link href="/login" className="mt-4 inline-block text-sm font-semibold text-scrub hover:underline">
          Back to sign in
        </Link>
      </AuthFrame>
    );
  }

  const handle = (err: unknown) => {
    if (isApiError(err) && err.status === 429) cooldown.start(err.retryAfter);
    else setError(isApiError(err) ? err.detail : "Something went wrong. Try again.");
  };

  const register = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8 || password.length > 128) {
      setError("Use a password of 8 to 128 characters.");
      return;
    }
    setBusy(true);
    try {
      await api.post("/auth/register", { email: email.trim(), password, full_name: fullName.trim() || undefined }, { anonymous: true });
      setStep("code");
      setInfo("We emailed you a six-digit code. It can take a few seconds to arrive and works for 5 minutes.");
    } catch (err) {
      handle(err);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^\d{6}$/.test(code)) {
      setError("The code is six digits.");
      return;
    }
    setBusy(true);
    try {
      await api.post("/auth/verify-email", { email: email.trim(), code, password }, { anonymous: true });
      router.replace("/login?message=password-set");
    } catch (err) {
      handle(err);
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(null);
    try {
      const r = await api.post<{ detail?: string }>("/auth/verify-email/resend", { email: email.trim() }, { anonymous: true });
      setInfo(r?.detail || "If the address needs a code, a new one is on its way.");
    } catch (err) {
      handle(err);
    }
  };

  return (
    <AuthFrame title={step === "form" ? "Create an account" : "Confirm your email"}>
      {error && (
        <div role="alert" className="mb-4 rounded-md border border-alert/30 bg-alert-soft px-3 py-2 text-sm font-medium">
          {error}
        </div>
      )}
      {cooldown.left > 0 && (
        <Notice tone="caution" title="Too many requests" className="mb-4">
          Try again in {cooldown.left} seconds.
        </Notice>
      )}
      {step === "form" ? (
        <form onSubmit={register} className="space-y-4" noValidate>
          <Field label="Full name" htmlFor="full-name" optional>
            <Input {...fieldAria("full-name")} value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={255} autoComplete="name" />
          </Field>
          <Field label="Email" htmlFor="email">
            <Input {...fieldAria("email")} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          </Field>
          <Field label="Password" htmlFor="password" hint="8 to 128 characters.">
            <Input {...fieldAria("password", undefined, true)} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" maxLength={128} />
          </Field>
          <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy} disabled={cooldown.left > 0}>
            Create account
          </Button>
          <Link href="/login" className="block text-sm font-semibold text-scrub hover:underline">
            I already have an account
          </Link>
        </form>
      ) : (
        <form onSubmit={verify} className="space-y-4" noValidate>
          {info && <Notice tone="calm">{info}</Notice>}
          <Field label="Six-digit code" htmlFor="code">
            <Input
              {...fieldAria("code")}
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className="font-mono text-lg tracking-[0.3em]"
              autoFocus
            />
          </Field>
          <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy} disabled={cooldown.left > 0}>
            Confirm email
          </Button>
          <button type="button" onClick={resend} className="text-sm font-semibold text-scrub hover:underline" disabled={cooldown.left > 0}>
            Send a new code
          </button>
        </form>
      )}
    </AuthFrame>
  );
}
