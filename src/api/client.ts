import { config } from "@/config";
import {
  clearSession,
  loadSession,
  saveSession,
  sessionFromTokens,
  type Session,
} from "./session";
import type { LoginResult, TokenPair, TwoFactorChallenge } from "./types";

/* ------------------------------------------------------------------ errors */

export interface FieldError {
  type: string;
  loc: (string | number)[];
  msg: string;
  ctx?: Record<string, unknown>;
}

/**
 * Every failure the UI sees. `detail` is always a sentence for people (guide 6.3).
 * `body` keeps extra fields: `matches`, `current_version`, `appointments`.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;
  readonly fields: FieldError[];
  readonly requestId: string | null;
  readonly retryAfter: number | null;
  readonly body: Record<string, unknown>;
  /** The request may or may not have reached the server (guide 9.3). */
  readonly networkError: boolean;

  constructor(init: {
    status: number;
    detail: string;
    fields?: FieldError[];
    requestId?: string | null;
    retryAfter?: number | null;
    body?: Record<string, unknown>;
    networkError?: boolean;
  }) {
    super(init.detail);
    this.name = "ApiError";
    this.status = init.status;
    this.detail = init.detail;
    this.fields = init.fields ?? [];
    this.requestId = init.requestId ?? null;
    this.retryAfter = init.retryAfter ?? null;
    this.body = init.body ?? {};
    this.networkError = init.networkError ?? false;
  }
}

export class SignedOutError extends Error {
  constructor() {
    super("Your session has ended. Sign in again.");
    this.name = "SignedOutError";
  }
}

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;

/** The one 409 that means "nothing was saved, repeat it" (guide 6.6). */
const DEADLOCK_DETAIL = "Another change to the same records got in the way. Please try again.";

/* --------------------------------------------------------- signed-out hook */

const signedOutListeners = new Set<() => void>();
export function onSignedOut(listener: () => void) {
  signedOutListeners.add(listener);
  return () => signedOutListeners.delete(listener);
}
function signOutLocally() {
  clearSession();
  signedOutListeners.forEach((l) => l());
}

/* ------------------------------------------------- two-factor required hook */

/**
 * Guide 3.1: when the hospital requires two-factor login, an account without it gets
 * this 403 from every screen. It is caught once, here, and the app routes to set-up.
 */
const TWO_FACTOR_REQUIRED = "Set up two-factor login first";
const twoFactorListeners = new Set<() => void>();
export function onTwoFactorRequired(listener: () => void) {
  twoFactorListeners.add(listener);
  return () => twoFactorListeners.delete(listener);
}
export const isTwoFactorRequired = (e: unknown) =>
  isApiError(e) && e.status === 403 && e.detail.startsWith(TWO_FACTOR_REQUIRED);

/* ------------------------------------------------- missing-permission hook */

/** Guide 4.6: roles may have changed, so any read or write refused this way refetches the user. */
const missingPermissionListeners = new Set<() => void>();
export function onMissingPermission(listener: () => void) {
  missingPermissionListeners.add(listener);
  return () => missingPermissionListeners.delete(listener);
}
const isMissingPermission = (e: ApiError) => e.status === 403 && e.detail.startsWith("Missing permission");

/* ------------------------------------------------------------- refreshing */

/**
 * Signing in, refreshing, signing out and the public forms never refresh (guide 4.3). These
 * /auth paths belong to a signed-in user and take the access token like any other call.
 */
const SIGNED_IN_AUTH_PATH = /^\/auth\/(logout-all|2fa)(\/|$)/;

let inTabRefresh: Promise<Session> | null = null;

async function doRefresh(failedAccess: string | null): Promise<Session> {
  const current = loadSession(); // re-read under the lock: another tab may have refreshed
  if (!current) throw new SignedOutError();
  if (current.access !== failedAccess && current.accessExpiresAt > Date.now() + 5_000) {
    return current;
  }
  let res: Response;
  try {
    res = await fetch(`${config.apiBaseUrl}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ refresh_token: current.refresh }),
      cache: "no-store",
    });
  } catch {
    throw new ApiError({
      status: 0,
      detail: "Couldn't reach the server. Check the connection and try again.",
      networkError: true,
    });
  }
  if (res.status === 401) {
    signOutLocally();
    throw new SignedOutError();
  }
  if (!res.ok) throw await toApiError(res); // 429/503: keep the tokens, try later
  const next = sessionFromTokens((await res.json()) as TokenPair);
  saveSession(next); // first thing: the old refresh token is already dead
  return next;
}

/** One refresh at a time, within the tab and across tabs (guide 4.3). */
export function refreshSession(failedAccess: string | null): Promise<Session> {
  if (inTabRefresh) return inTabRefresh;
  const run = (): Promise<Session> =>
    typeof navigator !== "undefined" && "locks" in navigator && navigator.locks
      ? (navigator.locks.request("erp-token-refresh", () => doRefresh(failedAccess)) as unknown as Promise<Session>)
      : doRefresh(failedAccess);
  const pending = run().finally(() => {
    inTabRefresh = null;
  });
  inTabRefresh = pending;
  return pending;
}

/* ---------------------------------------------------------------- request */

/** Query parameters; a list repeats the name (`status=ordered&status=collected`). */
export type Query = Record<string, string | number | boolean | readonly string[] | null | undefined>;

export interface RequestOptions {
  query?: Query;
  body?: unknown;
  signal?: AbortSignal;
  /** Return the raw Response (CSV downloads). */
  raw?: boolean;
  /** Skip the bearer token and refresh logic (auth endpoints). */
  anonymous?: boolean;
}

export function buildUrl(path: string, query?: Query) {
  const url = `${config.apiBaseUrl}${path.startsWith("/") ? path : `/${path}`}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v)) for (const each of v) params.append(k, each);
    else params.set(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

async function toApiError(res: Response): Promise<ApiError> {
  const requestId = res.headers.get("X-Request-ID");
  const retryAfterHeader = res.headers.get("Retry-After");
  const retryAfter = retryAfterHeader ? Number(retryAfterHeader) || null : null;
  const type = res.headers.get("Content-Type") ?? "";

  if (type.includes("application/json")) {
    try {
      const body = (await res.json()) as Record<string, unknown>;
      const raw = body.detail;
      if (Array.isArray(raw)) {
        const fields = raw as FieldError[];
        const top = fields.find((f) => f.loc.length <= 1);
        return new ApiError({
          status: res.status,
          detail: top
            ? top.msg.replace(/^Value error, /, "")
            : "Some fields need attention. Check the highlighted fields.",
          fields,
          requestId,
          retryAfter,
          body,
        });
      }
      return new ApiError({
        status: res.status,
        detail: typeof raw === "string" && raw ? raw : fallbackDetail(res.status),
        requestId,
        retryAfter,
        body,
      });
    } catch {
      /* fall through to a generic message */
    }
  }
  return new ApiError({ status: res.status, detail: fallbackDetail(res.status), requestId, retryAfter });
}

function fallbackDetail(status: number) {
  if (status === 413) return "The request body is too large";
  if (status === 429) return "Too many requests, try again later";
  if (status === 503) return "Service unavailable, try again shortly";
  if (status === 401) return "Could not validate credentials";
  if (status === 403) return "You don't have permission to do that";
  if (status === 404) return "Not found";
  return "Something went wrong on the server. Quote the reference below if it keeps happening.";
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
  const isAuthPath = path.startsWith("/auth/") && !SIGNED_IN_AUTH_PATH.test(path);
  const anonymous = opts.anonymous ?? false;
  let session = anonymous ? null : loadSession();
  let refreshed = false;
  let deadlockRetries = 0;

  // Refresh shortly before expiry rather than waiting for a 401.
  if (session && !isAuthPath && session.accessExpiresAt < Date.now() + 10_000) {
    try {
      session = await refreshSession(session.access);
      refreshed = true;
    } catch (e) {
      if (e instanceof SignedOutError) throw e;
    }
  }

  for (;;) {
    const headers: Record<string, string> = { Accept: "application/json" };
    // A FormData body (an upload) sets its own multipart type, boundary included.
    const form = opts.body instanceof FormData;
    if (opts.body !== undefined && !form) headers["Content-Type"] = "application/json";
    if (session && !anonymous) headers.Authorization = `Bearer ${session.access}`;

    let res: Response;
    try {
      res = await fetch(buildUrl(path, opts.query), {
        method,
        headers,
        body: form ? (opts.body as FormData) : opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: opts.signal,
        cache: "no-store",
      });
    } catch (e) {
      if ((e as Error)?.name === "AbortError") throw e;
      throw new ApiError({
        status: 0,
        detail:
          method === "GET"
            ? "Couldn't reach the server. Check the connection and try again."
            : "Couldn't confirm with the server. Reload to check whether it was saved before trying again.",
        networkError: true,
      });
    }

    if (res.status === 401 && !isAuthPath && !anonymous) {
      if (refreshed || !session) {
        signOutLocally();
        throw new SignedOutError();
      }
      session = await refreshSession(session.access);
      refreshed = true;
      continue;
    }

    if (!res.ok) {
      const err = await toApiError(res);
      if (res.status === 409 && err.detail === DEADLOCK_DETAIL && deadlockRetries < 2) {
        deadlockRetries++;
        await sleep(150 + Math.random() * 450);
        continue;
      }
      if (isTwoFactorRequired(err)) twoFactorListeners.forEach((l) => l());
      if (isMissingPermission(err)) missingPermissionListeners.forEach((l) => l());
      throw err;
    }

    if (opts.raw) return res as unknown as T;
    if (res.status === 204 || res.headers.get("Content-Length") === "0") return undefined as T;
    const type = res.headers.get("Content-Type") ?? "";
    if (!type.includes("json")) return (await res.text()) as unknown as T;
    return (await res.json()) as T;
  }
}

export const api = {
  get: <T>(path: string, query?: Query, signal?: AbortSignal) =>
    request<T>("GET", path, { query, signal }),
  post: <T>(path: string, body?: unknown, opts?: Omit<RequestOptions, "body">) =>
    request<T>("POST", path, { ...opts, body: body ?? undefined }),
  patch: <T>(path: string, body: unknown) => request<T>("PATCH", path, { body }),
  put: <T>(path: string, body: unknown) => request<T>("PUT", path, { body }),
  delete: <T = void>(path: string) => request<T>("DELETE", path),
  /** `multipart/form-data` (file uploads). Never resend one blindly after a network error. */
  upload: <T>(path: string, form: FormData) => request<T>("POST", path, { body: form }),
};

/* ----------------------------------------------------------- auth helpers */

/** Signs in, or returns the challenge when the account needs a code too (guide 3.1). */
export async function login(email: string, password: string): Promise<TwoFactorChallenge | null> {
  const result = await request<LoginResult>("POST", "/auth/login", {
    body: { email, password },
    anonymous: true,
  });
  if ("two_factor_required" in result && result.two_factor_required) return result;
  saveSession(sessionFromTokens(result as TokenPair));
  return null;
}

/** The second step: a code from the authenticator app, or a recovery code. */
export async function loginWithCode(challenge: string, code: string) {
  const tokens = await request<TokenPair>("POST", "/auth/login/2fa", {
    body: { challenge, code },
    anonymous: true,
  });
  saveSession(sessionFromTokens(tokens));
}

export async function logout() {
  const session = loadSession();
  clearSession();
  if (session) {
    // Always 204; failures don't matter once the tokens are gone from this browser.
    await request("POST", "/auth/logout", {
      body: { refresh_token: session.refresh },
      anonymous: true,
    }).catch(() => undefined);
  }
}

export function hasSession() {
  return loadSession() !== null;
}

/* ------------------------------------------------------------ CSV export */

/** Reports need the Authorization header, so a plain link won't do (guide 6.11). */
/**
 * Open a PDF the API makes (guide 3.14) in a new tab. It needs the Authorization header, so
 * it is fetched and shown from a blob URL. The tab is opened before the fetch, while the
 * click still counts as the user's, or browsers block it; if it was blocked anyway the
 * file downloads instead. Errors close the tab and throw `ApiError` like any call.
 */
export async function openPdf(path: string, fallbackName: string, query?: Query) {
  const tab = window.open("", "_blank");
  try {
    const res = await request<Response>("GET", path, { query, raw: true });
    const url = URL.createObjectURL(await res.blob());
    if (tab && !tab.closed) {
      tab.opener = null;
      tab.location.replace(url);
      // Long enough for the tab to load it; the tab keeps its copy after that.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } else {
      const disposition = res.headers.get("Content-Disposition") ?? "";
      const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
      const a = Object.assign(document.createElement("a"), {
        href: url,
        download: match ? decodeURIComponent(match[1]) : fallbackName,
      });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  } catch (e) {
    tab?.close();
    throw e;
  }
}

export async function downloadFile(path: string, query: Query, fallbackName: string) {
  const res = await request<Response>("GET", path, { query, raw: true });
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
  const name = match ? decodeURIComponent(match[1]) : fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
