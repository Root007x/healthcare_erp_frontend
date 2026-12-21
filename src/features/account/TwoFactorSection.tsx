"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api, isApiError } from "@/api/client";
import { clearSession } from "@/api/session";
import type { RecoveryCodes, TwoFactorSetup, TwoFactorStatus } from "@/api/types";
import { RecoveryCodesView, handOverRecoveryCodes } from "@/auth/RecoveryCodes";
import {
  Button,
  DateTimeText,
  Dialog,
  ErrorNotice,
  Field,
  FormError,
  Ident,
  Input,
  KeyValues,
  LoadingBlock,
  Notice,
  Section,
  StatusMark,
  fieldAria,
} from "@/components/ui";
import { useCooldown } from "@/lib/hooks";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";

export const TWO_FACTOR_KEY = ["auth", "2fa"] as const;

const mono = {
  fontFamily: "'Roboto Mono', ui-monospace, SFMono-Regular, monospace",
} as const;

/** The SVG as an image source. An <img> needs the namespace that inline SVG may leave out. */
const svgSource = (svg: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    /xmlns=/.test(svg) ? svg : svg.replace(/<svg\b/, '<svg xmlns="http://www.w3.org/2000/svg"'),
  )}`;

/** Base32 in groups of four, for typing into the app by hand. */
const groupsOfFour = (s: string) => s.replace(/(.{4})/g, "$1 ").trim();

/**
 * Two-factor login (guide 3.1): set up with an authenticator app, recovery codes, and
 * turning it off. Turning it on or off signs out every session, this one included.
 */
export function TwoFactorSection() {
  const params = useSearchParams();
  const status = useQuery({
    queryKey: TWO_FACTOR_KEY,
    queryFn: ({ signal }) => api.get<TwoFactorStatus>("/auth/2fa", undefined, signal),
  });
  const sentHere = params.get("setup") === "two-factor";
  const loaded = !!status.data;

  // Sent here because the hospital requires it: this section is the next step, not the top of the page.
  const anchor = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);
  useEffect(() => {
    if (!sentHere || !loaded || scrolled.current) return;
    scrolled.current = true;
    anchor.current?.scrollIntoView({ block: "start" });
  }, [sentHere, loaded]);

  return (
    <Box ref={anchor} id="two-factor" sx={{ scrollMarginTop: "80px" }}>
      <Section
        title="Two-factor login"
        description="After your password, sign-in also asks for a code from an authenticator app on your phone, so a stolen password isn't enough."
      >
        {status.error ? (
          <ErrorNotice error={status.error} onRetry={() => status.refetch()} />
        ) : !status.data ? (
          <LoadingBlock label="Checking two-factor login" />
        ) : status.data.enabled ? (
          <EnabledView status={status.data} />
        ) : (
          <SetUp required={status.data.required} sentHere={sentHere} />
        )}
      </Section>
    </Box>
  );
}

/* ------------------------------------------------------------------ on */

function EnabledView({ status }: { status: TwoFactorStatus }) {
  const [dialog, setDialog] = useState<null | "codes" | "off">(null);
  return (
    <>
      <KeyValues
        items={[
          { label: "Status", value: <StatusMark tone="calm">On</StatusMark> },
          {
            label: "Turned on",
            value: status.enabled_at ? <DateTimeText iso={status.enabled_at} /> : null,
          },
          {
            label: "Recovery codes left",
            value:
              status.recovery_codes_left > 0 ? (
                String(status.recovery_codes_left)
              ) : (
                <Box component="span" sx={{ color: "warning.main" }}>
                  None: make new ones
                </Box>
              ),
          },
        ]}
      />
      {status.recovery_codes_left > 0 && status.recovery_codes_left <= 3 && (
        <Notice tone="caution" sx={{ mt: 1.5 }} title="Few recovery codes left">
          Make new ones before you run out. They are how you sign in if you lose your phone.
        </Notice>
      )}
      <Box sx={{ mt: 2, display: "flex", flexWrap: "wrap", gap: 1 }}>
        <Button onClick={() => setDialog("codes")}>New recovery codes</Button>
        {!status.required && (
          <Button variant="quiet-danger" onClick={() => setDialog("off")}>
            Turn off
          </Button>
        )}
      </Box>
      {status.required && (
        <Box component="p" sx={{ mt: 1, typography: "body2", color: "text.secondary" }}>
          The hospital requires two-factor login for staff, so it can&apos;t be turned off. If you lose your phone and
          your recovery codes, an administrator can reset it.
        </Box>
      )}
      {dialog && <PasswordAndCodeDialog kind={dialog} onClose={() => setDialog(null)} />}
    </>
  );
}

/** "New recovery codes" and "Turn off" both need the password and a code. */
function PasswordAndCodeDialog({ kind, onClose }: { kind: "codes" | "off"; onClose: () => void }) {
  const router = useRouter();
  const cooldown = useCooldown();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const off = kind === "off";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password || !code.trim()) {
      setError("Enter your password and a code.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (off) {
        await api.post<void>("/auth/2fa/disable", {
          password,
          code: code.trim(),
        });
        // Every session ended, this one included.
        clearSession();
        router.replace("/login?message=two-factor-off");
        return;
      }
      const r = await api.post<RecoveryCodes>("/auth/2fa/recovery-codes", {
        password,
        code: code.trim(),
      });
      setCodes(r.codes);
    } catch (err) {
      if (isApiError(err) && err.status === 429) cooldown.start(err.retryAfter);
      setError(isApiError(err) ? err.detail : "Couldn't reach the server. Try again.");
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  if (codes) {
    return (
      <Dialog open onOpenChange={() => undefined} title="Your new recovery codes" dismissable={false} size="md">
        <RecoveryCodesView codes={codes} onDone={onClose} doneLabel="I've saved them" />
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={off ? "Turn off two-factor login?" : "Make new recovery codes?"}
      description={
        off
          ? "Sign-in will ask for your password only. You'll be signed out everywhere, this browser included."
          : "Your current recovery codes stop working."
      }
      dismissable={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="two-factor-confirm"
            variant={off ? "danger" : "primary"}
            loading={busy}
            disabled={cooldown.left > 0}
          >
            {cooldown.left > 0 ? `Try again in ${cooldown.left} s` : off ? "Turn off" : "Make new codes"}
          </Button>
        </>
      }
    >
      <Stack component="form" id="two-factor-confirm" onSubmit={submit} noValidate spacing={2}>
        <FormError message={error} />
        <Field label="Password" htmlFor="tf-password" required>
          <Input
            {...fieldAria("tf-password")}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            maxLength={128}
            autoFocus
          />
        </Field>
        <Field label="Code" htmlFor="tf-code" hint="From your authenticator app, or a recovery code." required>
          <Input
            {...fieldAria("tf-code", undefined, true)}
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            maxLength={20}
            spellCheck={false}
            sx={mono}
          />
        </Field>
      </Stack>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ off */

type Step = { at: "start" } | { at: "password" } | { at: "scan"; setup: TwoFactorSetup };

function SetUp({ required, sentHere }: { required: boolean; sentHere: boolean }) {
  const router = useRouter();
  const cooldown = useCooldown();
  const [step, setStep] = useState<Step>({ at: "start" });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fail = (err: unknown) => {
    if (isApiError(err) && err.status === 429) cooldown.start(err.retryAfter);
    setError(isApiError(err) ? err.detail : "Couldn't reach the server. Try again.");
  };

  const start = async (e: FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError("Enter your password.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const setup = await api.post<TwoFactorSetup>("/auth/2fa/setup", {
        password,
      });
      setPassword("");
      setStep({ at: "scan", setup });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const enable = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code.replace(/\s/g, ""))) {
      setError("Enter the 6-digit code the app shows.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<RecoveryCodes>("/auth/2fa/enable", {
        code: code.replace(/\s/g, ""),
      });
      // Every session ended, this one included: the codes are shown on the login page.
      handOverRecoveryCodes(r.codes);
      clearSession();
      router.replace("/login?message=two-factor-on");
    } catch (err) {
      fail(err);
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  const status = (
    <>
      <KeyValues items={[{ label: "Status", value: <StatusMark tone="muted">Off</StatusMark> }]} />
      {required && (
        <Notice tone={sentHere ? "alert" : "caution"} live="polite" sx={{ mt: 1.5 }} title="The hospital requires it">
          Set up two-factor login to use the rest of the system. Until then only this page works.
        </Notice>
      )}
    </>
  );

  if (step.at === "start") {
    return (
      <>
        {status}
        <Button variant="primary" sx={{ mt: 2 }} onClick={() => setStep({ at: "password" })}>
          Set up two-factor login
        </Button>
      </>
    );
  }

  if (step.at === "password") {
    return (
      <Stack component="form" onSubmit={start} noValidate spacing={2} sx={{ maxWidth: "448px" }}>
        {status}
        <FormError message={error} />
        <Field
          label="Your password"
          htmlFor="tf-setup-password"
          hint="To check it's you before linking a phone."
          required
        >
          <Input
            {...fieldAria("tf-setup-password", undefined, true)}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            maxLength={128}
            autoFocus
          />
        </Field>
        <Box sx={{ display: "flex", gap: 1 }}>
          <Button type="submit" variant="primary" loading={busy} disabled={cooldown.left > 0}>
            {cooldown.left > 0 ? `Try again in ${cooldown.left} s` : "Continue"}
          </Button>
          <Button variant="ghost" onClick={() => setStep({ at: "start" })} disabled={busy}>
            Cancel
          </Button>
        </Box>
      </Stack>
    );
  }

  return (
    <Stack component="form" onSubmit={enable} noValidate spacing={2}>
      <Box
        component="ol"
        sx={{
          pl: 2.5,
          listStyle: "decimal",
          typography: "body2",
          "& > li": { mb: 0.5 },
        }}
      >
        <li>Open an authenticator app on your phone and add an account.</li>
        <li>Scan this code, or type the key below by hand.</li>
        <li>Enter the 6-digit code the app then shows.</li>
      </Box>
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          gap: 3,
          alignItems: "center",
        }}
      >
        <Box
          component="img"
          // The server's QR code, shown as an image: an SVG in <img> can't run scripts.
          src={svgSource(step.setup.qr_svg)}
          alt="QR code to scan with the authenticator app"
          sx={{
            width: 184,
            height: 184,
            p: 1,
            bgcolor: "#fff",
            border: 1,
            borderColor: "divider",
            borderRadius: "8px",
          }}
        />
        <Box sx={{ minWidth: 0 }}>
          <Box component="p" sx={{ typography: "body2", color: "text.secondary" }}>
            Key to type instead
          </Box>
          <Ident copy sx={{ fontSize: "1rem", wordBreak: "break-all" }}>
            {groupsOfFour(step.setup.secret)}
          </Ident>
        </Box>
      </Box>
      <FormError message={error} />
      <Field label="Code from the app" htmlFor="tf-enable-code" required sx={{ maxWidth: "240px" }}>
        <Input
          {...fieldAria("tf-enable-code")}
          autoComplete="one-time-code"
          inputMode="numeric"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          maxLength={7}
          autoFocus
          sx={{ ...mono, letterSpacing: "0.1em" }}
        />
      </Field>
      <Box sx={{ display: "flex", gap: 1 }}>
        <Button type="submit" variant="primary" loading={busy} disabled={cooldown.left > 0}>
          {cooldown.left > 0 ? `Try again in ${cooldown.left} s` : "Turn on"}
        </Button>
        <Button variant="ghost" onClick={() => setStep({ at: "start" })} disabled={busy}>
          Cancel
        </Button>
      </Box>
    </Stack>
  );
}
