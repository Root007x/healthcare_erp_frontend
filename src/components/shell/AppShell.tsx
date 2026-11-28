"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { Dialog as D } from "radix-ui";
import { ChevronDown, LogOut, Menu as MenuIcon, UserRound, X } from "lucide-react";
import { api, isApiError } from "@/api/client";
import { hasSession } from "@/api/client";
import type { Patient } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { config } from "@/config";
import { cn } from "@/lib/cn";
import { useHospitalZone, useMounted, useNow } from "@/lib/hooks";
import { hospitalClock, zoneShortName } from "@/lib/time";
import { LoadingBlock, Menu, MenuItem, MenuLabel, MenuSeparator, Spinner } from "@/components/ui";
import { visibleNav } from "./nav";

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5 px-4 py-4">
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="7" fill="var(--color-scrub)" />
        <path d="M13 7h6v6h6v6h-6v6h-6v-6H7v-6h6z" fill="var(--color-paper)" />
      </svg>
      <span className="text-[0.95rem] font-semibold leading-tight text-ink">{config.hospitalName}</span>
    </Link>
  );
}

function SideNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { canAll, canAny, doctorId } = useAuth();
  const groups = visibleNav(canAll, canAny, !!doctorId);
  // The drawer and the sidebar can both be mounted: keep their label ids apart.
  const navId = useId();
  // Longest matching href wins, so /billing/invoices doesn't also light up /billing.
  const all = groups.flatMap((g) => g.items.map((i) => i.href));
  const active = all
    .filter((h) => pathname === h || pathname.startsWith(h + "/"))
    .sort((a, b) => b.length - a.length)[0];

  return (
    <nav aria-label="Main" className="flex-1 overflow-y-auto px-2 pb-6">
      {groups.map((g) => (
        <div key={g.label} className="mt-4 first:mt-1">
          <p id={`${navId}-${g.label}`} className="px-2 pb-1 text-xs font-semibold text-ink-3">
            {g.label}
          </p>
          <ul aria-labelledby={`${navId}-${g.label}`}>
            {g.items.map((item) => {
              const isActive = item.href === active;
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "relative flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm",
                      isActive
                        ? "bg-surface font-semibold text-ink shadow-[inset_0_0_0_1px_var(--color-rule)]"
                        : "text-ink-2 hover:bg-paper-2 hover:text-ink",
                    )}
                  >
                    {isActive && <span className="absolute -left-2 top-1.5 bottom-1.5 w-[3px] rounded-r bg-scrub" aria-hidden />}
                    <Icon className={cn("size-4 shrink-0", isActive ? "text-scrub" : "text-ink-3")} aria-hidden />
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function HospitalClock() {
  useHospitalZone();
  const now = useNow(15_000);
  const { day, time } = hospitalClock(now);
  return (
    <div className="hidden text-right leading-tight sm:block" title="Hospital time">
      <p className="text-sm font-semibold tabular text-ink">
        {day}, {time}
      </p>
      <p className="text-xs text-ink-3">{zoneShortName()} time</p>
    </div>
  );
}

/** Open a patient straight from the number on their card (guide 3.2). */
function PatientJump() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const n = value.trim();
    if (!n) return;
    setBusy(true);
    setError(null);
    try {
      const p = await api.get<Patient>(`/patients/by-number/${encodeURIComponent(n)}`);
      setValue("");
      router.push(`/patients/${p.id}`);
    } catch (err) {
      setError(isApiError(err) ? err.detail : "Couldn't look that number up.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="relative w-full max-w-64" role="search">
      <label htmlFor="patient-jump" className="sr-only">
        Open patient by number
      </label>
      <input
        id="patient-jump"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setError(null);
        }}
        placeholder="Patient number, e.g. P-000123"
        autoComplete="off"
        spellCheck={false}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "patient-jump-error" : undefined}
        className={cn(
          "h-9 w-full rounded-md border bg-surface px-3 pr-8 font-mono text-sm placeholder:font-sans placeholder:text-ink-3",
          "hover:border-ink-3 focus:outline-none focus:ring-1",
          error ? "border-alert focus:border-alert focus:ring-alert" : "border-control focus:border-scrub focus:ring-scrub",
        )}
      />
      {busy && <Spinner className="absolute right-2.5 top-2.5 size-4 text-ink-3" />}
      {error && (
        <p
          id="patient-jump-error"
          role="alert"
          className="absolute left-0 top-full z-30 mt-1 rounded-md bg-ink px-2.5 py-1 text-xs text-white shadow-pop"
        >
          {error}
        </p>
      )}
    </form>
  );
}

function UserMenu() {
  const { user, staff, signOut } = useAuth();
  const router = useRouter();
  if (!user) return null;
  const name = user.full_name || user.email;
  return (
    <Menu
      trigger={
        <button
          type="button"
          className="flex items-center gap-2 rounded-md py-1 pl-1 pr-1.5 text-left hover:bg-paper-2"
          aria-label="Account menu"
        >
          <span className="flex size-8 items-center justify-center rounded-full bg-scrub-soft text-sm font-semibold text-scrub-ink">
            {initials(name)}
          </span>
          <span className="hidden leading-tight md:block">
            <span className="block max-w-40 truncate text-sm font-semibold text-ink">{name}</span>
            <span className="block max-w-40 truncate text-xs text-ink-3">
              {staff?.designation || user.roles.map((r) => r.name.replace(/_/g, " ")).join(", ") || "No role"}
            </span>
          </span>
          <ChevronDown className="size-4 text-ink-3" aria-hidden />
        </button>
      }
    >
      <MenuLabel>{user.email}</MenuLabel>
      <MenuSeparator />
      <MenuItem icon={<UserRound className="size-4" />} onSelect={() => router.push("/account")}>
        My account
      </MenuItem>
      <MenuItem icon={<LogOut className="size-4" />} onSelect={() => void signOut()}>
        Sign out
      </MenuItem>
    </Menu>
  );
}

function initials(name: string) {
  const parts = name.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, loading, can } = useAuth();
  const [drawer, setDrawer] = useState(false);
  const mounted = useMounted();
  useEffect(() => {
    if (mounted && !hasSession()) {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [mounted, pathname, router]);

  if (!mounted || loading || !user) {
    return (
      <div className="grid min-h-dvh place-items-center">
        <LoadingBlock label="Opening your workspace" />
      </div>
    );
  }

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-ink focus:shadow-pop"
      >
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-dvh print:!hidden flex-col border-r border-rule bg-paper lg:flex">
        <Brand />
        <SideNav />
      </aside>

      <D.Root open={drawer} onOpenChange={setDrawer}>
        <D.Portal>
          <D.Overlay className="fixed inset-0 z-40 bg-ink/35 lg:hidden" />
          <D.Content className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col bg-paper shadow-pop lg:hidden">
            <D.Title className="sr-only">Navigation</D.Title>
            <D.Description className="sr-only">Main navigation</D.Description>
            <div className="flex items-center justify-between pr-2">
              <Brand />
              <D.Close className="rounded-md p-2 text-ink-2 hover:bg-paper-2" aria-label="Close navigation">
                <X className="size-5" />
              </D.Close>
            </div>
            <SideNav onNavigate={() => setDrawer(false)} />
          </D.Content>
        </D.Portal>
      </D.Root>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 print:hidden items-center gap-3 border-b border-rule bg-paper px-4 sm:px-6">
          <button
            type="button"
            className="-ml-1 rounded-md p-2 text-ink-2 hover:bg-paper-2 lg:hidden"
            onClick={() => setDrawer(true)}
            aria-label="Open navigation"
          >
            <MenuIcon className="size-5" />
          </button>
          {can("patients:read") ? <PatientJump /> : <div className="flex-1" />}
          <div className="ml-auto flex items-center gap-4">
            <HospitalClock />
            <UserMenu />
          </div>
        </header>
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1280px] px-4 py-6 outline-none sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
