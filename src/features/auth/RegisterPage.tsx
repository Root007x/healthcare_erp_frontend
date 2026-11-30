"use client";

import Box from "@mui/material/Box";
import MuiLink from "@mui/material/Link";
import Stack from "@mui/material/Stack";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, isApiError } from "@/api/client";
import { config } from "@/config";
import { Button, Field, FormError, Input, Notice, TextLink, fieldAria } from "@/components/ui";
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
        <Box component="p" sx={{ m: 0, color: "text.secondary" }}>
          Staff accounts are created by invitation. Ask an administrator to invite you.
        </Box>
        <TextLink href="/login" sx={{ fontWeight: 500, typography: "body2", display: "inline-block", mt: 2 }}>
          Back to sign in
        </TextLink>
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
      <FormError message={error} sx={{ mb: 2 }} />
      {cooldown.left > 0 && (
        <Notice tone="caution" title="Too many requests" sx={{ mb: 2 }}>
          Try again in {cooldown.left} seconds.
        </Notice>
      )}
      {step === "form" ? (
        <Stack component="form" onSubmit={register} noValidate spacing={2}>
          <Field label="Full name" htmlFor="full-name" optional>
            <Input {...fieldAria("full-name")} value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={255} autoComplete="name" />
          </Field>
          <Field label="Email" htmlFor="email">
            <Input {...fieldAria("email")} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          </Field>
          <Field label="Password" htmlFor="password" hint="8 to 128 characters.">
            <Input {...fieldAria("password", undefined, true)} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" maxLength={128} />
          </Field>
          <Button type="submit" variant="primary" size="lg" sx={{ width: "100%" }} loading={busy} disabled={cooldown.left > 0}>
            Create account
          </Button>
          <TextLink href="/login" sx={{ fontWeight: 500, typography: "body2", display: "block" }}>
            I already have an account
          </TextLink>
        </Stack>
      ) : (
        <Stack component="form" onSubmit={verify} noValidate spacing={2}>
          {info && <Notice tone="calm">{info}</Notice>}
          <Field label="Six-digit code" htmlFor="code">
            <Input
              {...fieldAria("code")}
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              sx={{ "& input": { typography: "mono", fontSize: "1.075rem", letterSpacing: "0.3em" } }}
              autoFocus
            />
          </Field>
          <Button type="submit" variant="primary" size="lg" sx={{ width: "100%" }} loading={busy} disabled={cooldown.left > 0}>
            Confirm email
          </Button>
          <MuiLink
            component="button"
            type="button"
            onClick={resend}
            disabled={cooldown.left > 0}
            sx={{ alignSelf: "flex-start", typography: "body2", fontWeight: 500, textUnderlineOffset: "4px" }}
          >
            Send a new code
          </MuiLink>
        </Stack>
      )}
    </AuthFrame>
  );
}
