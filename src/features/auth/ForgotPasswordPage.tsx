"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { api, isApiError } from "@/api/client";
import { Button, Field, Input, Notice, fieldAria } from "@/components/ui";
import { useCooldown } from "@/lib/hooks";
import { AuthFrame } from "./AuthFrame";

const SENT = "If this email has an account, a link to reset the password is on its way.";

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cooldown = useCooldown();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ detail?: string }>("/auth/password/forgot", { email: email.trim() }, { anonymous: true });
      // Same sentence whatever the email: never suggest whether an account exists.
      setSent(res?.detail || SENT);
    } catch (err) {
      if (isApiError(err) && err.status === 429) cooldown.start(err.retryAfter);
      else setError(isApiError(err) ? err.detail : "Couldn't send the link. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthFrame title="Reset your password" intro="We'll email a link that lets you choose a new password. It works for 30 minutes.">
      {sent ? (
        <div className="space-y-4">
          <Notice tone="calm" title="Check your email">
            {sent}
          </Notice>
          <Link href="/login" className="text-sm font-semibold text-scrub hover:underline">
            Back to sign in
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error && (
            <div role="alert" className="rounded-md border border-alert/30 bg-alert-soft px-3 py-2 text-sm font-medium">
              {error}
            </div>
          )}
          {cooldown.left > 0 && (
            <Notice tone="caution" title="Too many requests">
              Try again in {cooldown.left} seconds.
            </Notice>
          )}
          <Field label="Email" htmlFor="email">
            <Input {...fieldAria("email")} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          </Field>
          <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy} disabled={cooldown.left > 0}>
            Send reset link
          </Button>
          <Link href="/login" className="block text-sm font-semibold text-scrub hover:underline">
            Back to sign in
          </Link>
        </form>
      )}
    </AuthFrame>
  );
}
