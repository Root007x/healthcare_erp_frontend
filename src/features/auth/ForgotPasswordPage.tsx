"use client";

import Stack from "@mui/material/Stack";
import { useState, type FormEvent } from "react";
import { api, isApiError } from "@/api/client";
import { Button, Field, FormError, Input, Notice, TextLink, fieldAria } from "@/components/ui";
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
        <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
          <Notice tone="calm" title="Check your email" sx={{ alignSelf: "stretch" }}>
            {sent}
          </Notice>
          <TextLink href="/login" sx={{ fontWeight: 500, typography: "body2" }}>
            Back to sign in
          </TextLink>
        </Stack>
      ) : (
        <Stack component="form" onSubmit={submit} noValidate spacing={2}>
          <FormError message={error} />
          {cooldown.left > 0 && (
            <Notice tone="caution" title="Too many requests">
              Try again in {cooldown.left} seconds.
            </Notice>
          )}
          <Field label="Email" htmlFor="email">
            <Input {...fieldAria("email")} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          </Field>
          <Button type="submit" variant="primary" size="lg" sx={{ width: "100%" }} loading={busy} disabled={cooldown.left > 0}>
            Send reset link
          </Button>
          <TextLink href="/login" sx={{ fontWeight: 500, typography: "body2", display: "block" }}>
            Back to sign in
          </TextLink>
        </Stack>
      )}
    </AuthFrame>
  );
}
