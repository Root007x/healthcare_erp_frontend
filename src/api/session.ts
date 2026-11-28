import { config } from "@/config";
import type { TokenPair } from "./types";

/**
 * Token storage (guide 4.2/4.3).
 * - "local": the session is in localStorage so it survives reloads and is shared by tabs.
 *   Refreshing is serialised across tabs with the Web Locks API.
 * - "memory": nothing is persisted; every reload or new tab signs in again.
 * Clinical data is never written here.
 */
export interface Session {
  access: string;
  refresh: string;
  accessExpiresAt: number;
}

const KEY = "erp.session";
let memory: Session | null = null;
const listeners = new Set<(s: Session | null) => void>();

function canUseStorage() {
  return config.refreshTokenStorage === "local" && typeof window !== "undefined";
}

export function loadSession(): Session | null {
  if (!canUseStorage()) return memory;
  try {
    const raw = window.localStorage.getItem(KEY);
    memory = raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    // Storage blocked: fall back to what this tab holds.
  }
  return memory;
}

export function saveSession(next: Session) {
  memory = next;
  if (canUseStorage()) {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* storage full or blocked: the tab keeps working from memory */
    }
  }
  listeners.forEach((l) => l(next));
}

export function clearSession() {
  memory = null;
  if (canUseStorage()) {
    try {
      window.localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
  }
  listeners.forEach((l) => l(null));
}

export function sessionFromTokens(t: TokenPair): Session {
  return {
    access: t.access_token,
    refresh: t.refresh_token,
    accessExpiresAt: Date.now() + t.expires_in * 1000,
  };
}

export function subscribeSession(listener: (s: Session | null) => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Another tab signed in, refreshed or signed out. */
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY) return;
    memory = e.newValue ? (JSON.parse(e.newValue) as Session) : null;
    listeners.forEach((l) => l(memory));
  });
}
