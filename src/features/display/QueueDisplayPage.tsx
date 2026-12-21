"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { DisplayBoard, QueueDisplay } from "@/api/types";
import { useDepartments } from "@/api/lookups";
import { useAuth } from "@/auth/AuthProvider";
import { Button, Field, FormError, Input, Notice, Select } from "@/components/ui";
import { config } from "@/config";
import { formatDay, formatTime } from "@/lib/time";
import Box from "@mui/material/Box";

/**
 * The waiting-room screen (guide 3.4). No sign-in: the screen holds the hospital's
 * display key in its own configuration (this browser's storage), never in the URL, and
 * sends it as `X-Display-Key`. That header is why it calls the API with its own fetch
 * rather than `@/api/client`, which sends only the three standard headers. The feed
 * has queue numbers only: no names, no urgency, waiting numbers lowest first.
 */

const STORE_KEY = "hospital-erp:queue-display";
const POLL_MS = 8_000;
/** After this long without a fresh board the screen says it isn't current. */
const STALE_MS = 30_000;

interface ScreenConfig {
  key: string;
  departmentId: string | null;
  departmentName: string | null;
}

/* ----------------------------------------------------- screen configuration */

const listeners = new Set<() => void>();
function readConfig(): string | null {
  try {
    return localStorage.getItem(STORE_KEY);
  } catch {
    return null;
  }
}
function writeConfig(c: ScreenConfig | null) {
  try {
    if (c) localStorage.setItem(STORE_KEY, JSON.stringify(c));
    else localStorage.removeItem(STORE_KEY);
  } catch {
    // Private mode without storage: the screen asks again after a reload.
  }
  listeners.forEach((l) => l());
}
function useScreenConfig(): ScreenConfig | null | undefined {
  const raw = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      window.addEventListener("storage", cb);
      return () => {
        listeners.delete(cb);
        window.removeEventListener("storage", cb);
      };
    },
    readConfig,
    () => undefined as unknown as string, // server render: unknown yet
  );
  if (raw === undefined) return undefined;
  if (!raw) return null;
  try {
    const c = JSON.parse(raw) as ScreenConfig;
    return c && typeof c.key === "string" && c.key ? c : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------- feed */

type FeedProblem = { kind: "key" | "off" | "slow" | "network" | "other"; detail: string; retryAfter?: number };

async function readFeed(c: ScreenConfig, signal: AbortSignal): Promise<QueueDisplay> {
  const qs = c.departmentId ? `?department_id=${encodeURIComponent(c.departmentId)}` : "";
  let res: Response;
  try {
    res = await fetch(`${config.apiBaseUrl}/queue-display${qs}`, {
      headers: { Accept: "application/json", "X-Display-Key": c.key },
      cache: "no-store",
      credentials: "omit",
      signal,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw { kind: "network", detail: "Can't reach the hospital's system." } satisfies FeedProblem;
  }
  if (res.ok) return (await res.json()) as QueueDisplay;
  let detail = `The feed answered ${res.status}.`;
  try {
    const body = (await res.json()) as { detail?: unknown };
    if (typeof body.detail === "string") detail = body.detail;
  } catch {
    // Not JSON: keep the status.
  }
  if (res.status === 401) throw { kind: "key", detail } satisfies FeedProblem;
  if (res.status === 404) throw { kind: "off", detail } satisfies FeedProblem;
  if (res.status === 429) {
    const after = Number(res.headers.get("Retry-After"));
    throw { kind: "slow", detail, retryAfter: Number.isFinite(after) && after > 0 ? after : 30 } satisfies FeedProblem;
  }
  throw { kind: "other", detail } satisfies FeedProblem;
}

function useFeed(c: ScreenConfig) {
  const [board, setBoard] = useState<QueueDisplay | null>(null);
  const [problem, setProblem] = useState<FeedProblem | null>(null);
  const [lastOk, setLastOk] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      let wait = POLL_MS;
      try {
        const b = await readFeed(c, ctrl.signal);
        setBoard(b);
        setProblem(null);
        setLastOk(Date.now());
      } catch (e) {
        if ((e as Error)?.name === "AbortError") return;
        const p = e as FeedProblem;
        setProblem(p);
        // A wrong key or a feed that's off won't fix itself quickly: ask less often.
        if (p.kind === "slow") wait = (p.retryAfter ?? 30) * 1000;
        else if (p.kind === "key" || p.kind === "off") wait = 60_000;
      }
      if (!ctrl.signal.aborted) timer = setTimeout(tick, wait);
    };
    void tick();
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [c]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(t);
  }, []);

  const stale = lastOk !== null && now - lastOk > STALE_MS;
  return { board, problem, stale, lastOk };
}

/* ----------------------------------------------------------------- screen */

export function QueueDisplayPage() {
  const c = useScreenConfig();
  if (c === undefined) return null;
  return c ? <Screen c={c} /> : <Setup />;
}

function Screen({ c }: { c: ScreenConfig }) {
  const { board, problem, stale, lastOk } = useFeed(c);
  const fatal = problem && (problem.kind === "key" || problem.kind === "off");

  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "background.default", p: { xs: 2, md: 4 }, display: "flex", flexDirection: "column", gap: 3 }}>
      <Box component="header" sx={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 2, flexWrap: "wrap" }}>
        <Box>
          <Box component="h1" sx={{ m: 0, fontSize: { xs: "1.75rem", md: "2.5rem" }, fontWeight: 600, lineHeight: 1.15 }}>
            {config.hospitalName}
          </Box>
          <Box sx={{ fontSize: { xs: "1.1rem", md: "1.5rem" }, color: "text.secondary" }}>
            {c.departmentName ?? "Waiting room"}
            {board ? ` · ${formatDay(board.date, "long")}` : ""}
          </Box>
        </Box>
        <Box sx={{ textAlign: "right", color: "text.secondary", fontSize: "1rem", fontVariantNumeric: "tabular-nums" }}>
          {board && <>Updated {formatTime(board.updated_at)}</>}
          <Box>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => writeConfig(null)}
              sx={{ mt: 0.5, opacity: 0.5, "&:hover, &:focus-visible": { opacity: 1 } }}
            >
              Screen settings
            </Button>
          </Box>
        </Box>
      </Box>

      {fatal ? (
        <Notice tone="alert" title={problem.kind === "key" ? "This screen's display key isn't accepted" : "The waiting-room feed isn't available"}>
          {problem.detail}.{" "}
          {problem.kind === "key"
            ? "The key is wrong or the hospital changed it. Ask IT to enter the current key in Screen settings."
            : "The hospital has turned the feed off, or this screen's department no longer exists. Ask IT to check Screen settings."}
        </Notice>
      ) : (
        (stale || (problem && !board)) && (
          <Notice tone="caution" title="Not current" live="polite">
            {problem?.kind === "slow"
              ? "The screen is asking too often and is waiting before trying again."
              : (problem?.detail ?? "Trying to reach the hospital's system.")}
            {lastOk ? ` Last updated ${formatTime(new Date(lastOk).toISOString())}.` : ""}
          </Notice>
        )
      )}

      {board && !fatal && (
        board.doctors.length === 0 ? (
          <Box sx={{ flex: 1, display: "grid", placeItems: "center", fontSize: "2rem", color: "text.secondary" }}>
            No one is waiting right now.
          </Box>
        ) : (
          <Box
            component="ul"
            sx={{
              m: 0,
              p: 0,
              listStyle: "none",
              display: "grid",
              gap: { xs: 2, md: 3 },
              gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))", xl: "repeat(3, minmax(0, 1fr))" },
              opacity: stale ? 0.6 : 1,
            }}
          >
            {board.doctors.map((d) => (
              <DoctorCard key={d.doctor.id} d={d} />
            ))}
          </Box>
        )
      )}
    </Box>
  );
}

function DoctorCard({ d }: { d: DisplayBoard }) {
  const more = d.waiting - d.waiting_numbers.length;
  return (
    <Box component="li" sx={{ border: 1, borderColor: "divider", borderRadius: "8px", bgcolor: "background.paper", p: { xs: 2, md: 3 } }}>
      <Box component="h2" sx={{ m: 0, fontSize: { xs: "1.4rem", md: "1.75rem" }, fontWeight: 600 }}>
        {d.doctor.full_name}
      </Box>
      <Box sx={{ mt: 2, display: "flex", gap: 4, alignItems: "flex-end", flexWrap: "wrap" }}>
        <Box>
          <Box sx={{ fontSize: "1.1rem", color: "text.secondary" }}>With the doctor</Box>
          <Box
            sx={{
              fontSize: { xs: "3.5rem", md: "5rem" },
              fontWeight: 700,
              lineHeight: 1,
              fontVariantNumeric: "tabular-nums",
              color: d.now_seeing === null ? "text.muted" : "primary.main",
            }}
          >
            {d.now_seeing ?? <Box component="span" aria-label="No one">–</Box>}
          </Box>
        </Box>
        <Box sx={{ minWidth: 0 }}>
          {/* Not "next": urgent patients may be called before lower numbers. */}
          <Box sx={{ fontSize: "1.1rem", color: "text.secondary" }}>
            Waiting{d.waiting ? ` (${d.waiting})` : ""}
          </Box>
          <Box sx={{ fontSize: { xs: "1.75rem", md: "2.25rem" }, fontWeight: 600, fontVariantNumeric: "tabular-nums", display: "flex", gap: 2, flexWrap: "wrap" }}>
            {d.waiting_numbers.length ? d.waiting_numbers.map((n) => <span key={n}>{n}</span>) : <Box component="span" sx={{ color: "text.muted", fontWeight: 400 }}>None</Box>}
            {more > 0 && (
              <Box component="span" sx={{ color: "text.secondary", fontWeight: 400 }}>
                +{more} more
              </Box>
            )}
          </Box>
        </Box>
      </Box>
    </Box>
  );
}

/* ------------------------------------------------------------------ setup */

function Setup() {
  const { user, can } = useAuth();
  // Someone signed in on this browser (IT setting it up) can pick the department by name.
  const departments = useDepartments();
  const pick = !!user && can("departments:read");
  const [key, setKey] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [touched, setTouched] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);

  const keyProblem = key.trim() ? null : "Enter the display key.";
  const save = async () => {
    setTouched(true);
    if (keyProblem) return;
    const dept = departmentId.trim() || null;
    const c: ScreenConfig = {
      key: key.trim(),
      departmentId: dept,
      departmentName: dept ? (departments.data?.find((d) => d.id === dept)?.name ?? null) : null,
    };
    // Try it once before keeping it, so a typo shows here rather than on the wall.
    setChecking(true);
    setError(null);
    ctrl.current = new AbortController();
    try {
      await readFeed(c, ctrl.current.signal);
      writeConfig(c);
    } catch (e) {
      const p = e as FeedProblem;
      if ((e as Error)?.name === "AbortError") return;
      setError(p.kind === "network" ? `${p.detail} Check the connection and try again.` : p.detail);
    } finally {
      setChecking(false);
    }
  };

  return (
    <Box sx={{ minHeight: "100vh", display: "grid", placeItems: "center", p: 2, bgcolor: "background.default" }}>
      <Box
        component="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        noValidate
        sx={{ width: "100%", maxWidth: "480px", bgcolor: "background.paper", border: 1, borderColor: "divider", borderRadius: "8px", p: 3, "& > :not(:last-child)": { mb: 2 } }}
      >
        <Box component="h1" sx={{ m: 0, fontSize: "1.5rem", fontWeight: 600 }}>
          Set up the waiting-room screen
        </Box>
        <Box component="p" sx={{ m: 0, color: "text.secondary" }}>
          Shows the queue numbers with each doctor today, without names. The key is kept on this screen only. Don&apos;t
          sign in to staff accounts on a screen left in a waiting room.
        </Box>
        <FormError message={error} />
        <Field label="Display key" htmlFor="display-key" required error={touched ? (keyProblem ?? undefined) : undefined} hint="The hospital's QUEUE_DISPLAY_KEY, from IT.">
          <Input id="display-key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
        </Field>
        {pick ? (
          <Field label="Department" htmlFor="display-dept" optional hint="Only doctors who practise there. Leave it for every doctor.">
            <Select id="display-dept" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
              <option value="">Every doctor</option>
              {departments.data
                ?.filter((d) => d.is_active)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
            </Select>
          </Field>
        ) : (
          <Field label="Department id" htmlFor="display-dept" optional hint="Only doctors who practise there. Leave it empty for every doctor.">
            <Input id="display-dept" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} autoComplete="off" />
          </Field>
        )}
        <Button type="submit" variant="primary" loading={checking}>
          Start the screen
        </Button>
      </Box>
    </Box>
  );
}
