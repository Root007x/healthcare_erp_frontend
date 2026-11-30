"use client";

import Stack from "@mui/material/Stack";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { api, isApiError } from "@/api/client";
import { clearSession } from "@/api/session";
import { Button, Field, Input, LoadingBlock, Notice, TextLink, fieldAria } from "@/components/ui";
import { useCooldown } from "@/lib/hooks";
import { AuthFrame } from "./AuthFrame";

/**
 * Accept an invitation and reset a password share one endpoint (guide 3.1, 4.8).
 * The token is in the fragment so it never reaches a server or a Referer; read it, then
 * remove it from the address bar. It is never logged or sent anywhere else.
 */
export function SetPasswordPage({ mode }: { mode: "invite" | "reset" }) {
  const router = useRouter();
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cooldown = useCooldown();

  useEffect(() => {
    const t = new URLSearchParams(window.location.hash.slice(1)).get("token");
    // Reading the fragment is a one-time read from outside React (the address bar).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToken(t);
    if (window.location.hash) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (password.length < 8) next.password = "Use at least 8 characters.";
    else if (password.length > 128) next.password = "Use at most 128 characters.";
    if (confirm !== password) next.confirm = "The two passwords don't match.";
    setErrors(next);
    if (Object.keys(next).length || !token) return;
    setBusy(true);
    setFailure(null);
    try {
      await api.post("/auth/password/reset", { token, new_password: password }, { anonymous: true });
      clearSession(); // every existing session of the account has ended
      router.replace("/login?message=password-set");
    } catch (err) {
      if (isApiError(err) && err.status === 429) cooldown.start(err.retryAfter);
      else setFailure(isApiError(err) ? err.detail : "Couldn't set the password. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const title = mode === "invite" ? "Set up your account" : "Choose a new password";
  const intro =
    mode === "invite"
      ? "Choose the password you'll use to sign in. Afterwards, sign in with the email address the invitation was sent to."
      : "Choosing a new password signs you out on every device.";

  if (token === undefined) return <LoadingBlock />;

  if (!token) {
    return (
      <AuthFrame title={title}>
        <Notice tone="alert" title="This link is incomplete">
          Open the link from your email again, or copy the whole address into the browser.
        </Notice>
        <TextLink href="/forgot-password" sx={{ fontWeight: 500, typography: "body2", display: "inline-block", mt: 2 }}>
          Request a new link
        </TextLink>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame title={title} intro={intro}>
      <Stack component="form" onSubmit={submit} noValidate spacing={2}>
        {failure && (
          <Notice tone="alert" title={failure}>
            Request a new link with &ldquo;Forgot password&rdquo;. If this was an invitation, an administrator can also send a new one.
          </Notice>
        )}
        {cooldown.left > 0 && (
          <Notice tone="caution" title="Too many attempts">
            Try again in {cooldown.left} seconds.
          </Notice>
        )}
        <Field label="New password" htmlFor="new-password" hint="8 to 128 characters." error={errors.password}>
          <Input
            {...fieldAria("new-password", errors.password, true)}
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus
            maxLength={128}
          />
        </Field>
        <Field label="Type it again" htmlFor="confirm-password" error={errors.confirm}>
          <Input
            {...fieldAria("confirm-password", errors.confirm)}
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            maxLength={128}
          />
        </Field>
        <Button type="submit" variant="primary" size="lg" sx={{ width: "100%" }} loading={busy} disabled={cooldown.left > 0}>
          {mode === "invite" ? "Set password" : "Save new password"}
        </Button>
        {failure && (
          <TextLink href="/forgot-password" sx={{ fontWeight: 500, typography: "body2", display: "block" }}>
            Forgot password
          </TextLink>
        )}
      </Stack>
    </AuthFrame>
  );
}
