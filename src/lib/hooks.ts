"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { getHospitalZone, hospitalToday, subscribeHospitalZone } from "./time";

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Re-renders when the hospital zone becomes known from a response. */
export function useHospitalZone() {
  return useSyncExternalStore(subscribeHospitalZone, getHospitalZone, getHospitalZone);
}

/** The hospital's today, updating at midnight there. Prefer a server `today` when present. */
export function useHospitalToday(serverToday?: string | null) {
  useHospitalZone();
  const [today, setToday] = useState(() => hospitalToday());
  useEffect(() => {
    const t = setInterval(() => setToday(hospitalToday()), 60_000);
    return () => clearInterval(t);
  }, []);
  return serverToday || today;
}

export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/**
 * Search-param state, so filters survive reload and can be shared as links.
 * Never use it for clinical text.
 */
export function useSearchParamState(key: string, fallback = "") {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const value = params.get(key) ?? fallback;
  const setValue = useCallback(
    (next: string | null, extra?: Record<string, string | null>) => {
      const p = new URLSearchParams(params.toString());
      const apply = (k: string, v: string | null) => {
        if (v === null || v === "" || v === fallback) p.delete(k);
        else p.set(k, v);
      };
      apply(key, next);
      if (extra) Object.entries(extra).forEach(([k, v]) => apply(k, v));
      const qs = p.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, router, pathname, key, fallback],
  );
  return [value, setValue] as const;
}

export function useOffset(key = "offset") {
  const [raw, set] = useSearchParamState(key, "0");
  const offset = Math.max(0, Number(raw) || 0);
  return [offset, (n: number) => set(String(n))] as const;
}

/** True while the document is visible; used to pause polling (guide 9.1). */
export function useDocumentVisible() {
  return useSyncExternalStore(
    (cb) => {
      document.addEventListener("visibilitychange", cb);
      return () => document.removeEventListener("visibilitychange", cb);
    },
    () => document.visibilityState === "visible",
    () => true,
  );
}

const noopSubscribe = () => () => {};

/** False during server rendering and hydration, true afterwards. */
export function useMounted() {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

/** Seconds left before a rate-limited form may be sent again (guide 4.9). */
export function useCooldown() {
  const [until, setUntil] = useState<number | null>(null);
  const now = useNow(1000);
  const left = until ? Math.max(0, Math.ceil((until - now.getTime()) / 1000)) : 0;
  return {
    left,
    start: (seconds: number | null) => setUntil(Date.now() + (seconds ?? 60) * 1000),
  };
}

/** The content width of an element, kept current with a ResizeObserver (charts). */
export function useMeasuredWidth<T extends HTMLElement>(fallback = 640) {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const w = Math.floor(entries[0]?.contentRect.width ?? fallback);
      if (w > 0) setWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fallback]);
  return [ref, width] as const;
}

const GUARD_STATE = "__unsavedGuard";
let activeGuards = 0;

/**
 * Asks before unsaved work is lost: closing or reloading the tab (beforeunload), an
 * in-app link (same-origin anchor clicks), and Back/Forward (a sentinel history entry is
 * pushed while `dirty`; leaving it asks first). Programmatic `router.push` is not
 * covered: call `window.confirm(message)` yourself before one.
 */
export function useUnsavedChangesGuard(
  dirty: boolean,
  message = "Leave this page? What you've entered here will be lost.",
) {
  useEffect(() => {
    if (!dirty) return;

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };

    // In-app links don't fire beforeunload: ask before following them. Capture phase on
    // the document runs before Next's <Link> handler, so stopping here stops navigation.
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      if (!window.confirm(message)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    // Back/Forward: stand on a duplicate entry of this page, so leaving it pops to the
    // same URL first and we can ask. Next copies its router state into the new entry.
    const pushSentinel = () => {
      window.history.pushState({ ...(window.history.state ?? {}), [GUARD_STATE]: true }, "", window.location.href);
    };
    activeGuards += 1;
    if (!window.history.state?.[GUARD_STATE]) pushSentinel();
    const onPopState = () => {
      if (window.confirm(message)) {
        window.removeEventListener("popstate", onPopState);
        window.history.back();
      } else {
        pushSentinel();
      }
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPopState);
      // Saved (no longer dirty) while still on this page: drop the sentinel entry. Wait a
      // tick, so a guard that re-arms at once (Strict Mode, another dirty form) keeps it.
      activeGuards -= 1;
      setTimeout(() => {
        if (activeGuards === 0 && window.history.state?.[GUARD_STATE]) window.history.back();
      }, 0);
    };
  }, [dirty, message]);
}
