/**
 * The mock's tiny router on top of MSW. `route()` wraps every handler with:
 * - a random 80–250 ms latency so loading states are visible;
 * - an X-Request-ID header on every response (guide 6.12);
 * - bearer-token authentication (401 "Could not validate credentials");
 * - permission checks (403 "Missing permission: <code>");
 * - turning thrown ApiFail / ValidationFailed into {"detail": ...} bodies.
 *
 * Handlers return a plain value (200 JSON), a `Reply` (other status or no body) or a
 * Response, and receive a `Ctx` with the current user, params, query and body.
 */
import { delay, http, HttpResponse } from "msw";
import { config } from "@/config";
import type { Page, PersonRef } from "@/api/types";
import { personRef, permissionsOf } from "../domain";
import { persistSoon, syncAuth } from "../persist";
import { auth, db, type UserRow } from "../store";
import { ApiFail, forbidden, unauthorized } from "./errors";
import { randomHex } from "./random";
import { queryInt, ValidationFailed } from "./validate";

export class Reply {
  constructor(
    readonly body: unknown,
    readonly status = 200,
    readonly headers: Record<string, string> = {},
  ) {}
}

export const created = (body: unknown) => new Reply(body, 201);
export const accepted = (detail: string) => new Reply({ detail }, 202);
export const noContent = () => new Reply(null, 204);

export interface Ctx {
  request: Request;
  params: Record<string, string>;
  query: URLSearchParams;
  requestId: string;
  /** The signed-in user. Only null on public routes. */
  user: UserRow;
  actor: PersonRef;
  perms: Set<string>;
  /** The access token used for this request. */
  token: string | null;
  body: Record<string, unknown>;
  can(code: string): boolean;
  /** Throws 403 unless the user holds every code. */
  require(...codes: string[]): void;
  /** Throws 403 unless the user holds at least one code. */
  requireAny(...codes: string[]): void;
}

type Method = "get" | "post" | "patch" | "put" | "delete";
type Handler = (ctx: Ctx) => unknown | Promise<unknown>;

interface RouteOptions {
  /** Public route: no bearer token needed (login, refresh, password reset...). */
  public?: boolean;
  /** Permissions the caller must hold, all of them. */
  perms?: string[];
  /** Adds Cache-Control: no-store (auth responses). */
  noStore?: boolean;
}

export function authenticate(token: string | null): UserRow {
  if (!token) throw unauthorized();
  const row = auth.access[token];
  if (!row || row.expires_at < Date.now()) throw unauthorized();
  const user = db.users.find((u) => u.id === row.user_id);
  if (!user || !user.is_active) throw unauthorized();
  return user;
}

function bearer(request: Request): string | null {
  const h = request.headers.get("Authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1].trim() : null;
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  if (request.method === "GET" || request.method === "DELETE") return {};
  // An upload: text fields as strings, files as File (the attachments handler reads them).
  if ((request.headers.get("Content-Type") ?? "").includes("multipart/form-data")) {
    const form = await request.formData();
    return Object.fromEntries(form.entries());
  }
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    throw new ValidationFailed([
      { type: "model_attributes_type", loc: ["body"], msg: "Input should be a valid dictionary or object to extract fields from", input: parsed },
    ]);
  } catch (e) {
    if (e instanceof ValidationFailed) throw e;
    throw new ValidationFailed([{ type: "json_invalid", loc: ["body", 0], msg: "JSON decode error", input: {} }]);
  }
}

function missingMessage(codes: string[]) {
  return `Missing permission: ${codes.join(" or ")}`;
}

const TWO_FACTOR_REQUIRED = "Set up two-factor login first (POST /auth/2fa/setup): the hospital requires it";
const TWO_FACTOR_OPEN = (path: string) =>
  path.startsWith("/auth/") || path === "/users/me" || path === "/users/me/password";

export function route(method: Method, path: string, handler: Handler, opts: RouteOptions = {}) {
  return http[method](`${config.apiBaseUrl}${path}`, async ({ request, params }) => {
    await delay(80 + Math.floor(Math.random() * 170));
    const requestId = randomHex(16);
    const headers: Record<string, string> = { "X-Request-ID": requestId };
    if (opts.noStore) headers["Cache-Control"] = "no-store";

    try {
      syncAuth();
      const token = bearer(request);
      const user = opts.public ? (null as unknown as UserRow) : authenticate(token);
      const perms = user ? permissionsOf(user) : new Set<string>();
      const ctx: Ctx = {
        request,
        params: params as Record<string, string>,
        query: new URL(request.url).searchParams,
        requestId,
        user,
        actor: user ? personRef(user) : { id: "", full_name: null },
        perms,
        token,
        body: await readBody(request),
        can: (code) => perms.has(code),
        require: (...codes) => {
          const lacking = codes.filter((c) => !perms.has(c));
          if (lacking.length) throw forbidden(missingMessage([lacking[0]]));
        },
        requireAny: (...codes) => {
          if (!codes.some((c) => perms.has(c))) throw forbidden(missingMessage(codes));
        },
      };
      // Guide 3.1: when the hospital requires two-factor login, a staff account without
      // it may only use its account endpoints until it sets it up.
      if (user && auth.twoFactorRequired && !user.two_factor_enabled && perms.size > 0 && !TWO_FACTOR_OPEN(path)) {
        throw forbidden(TWO_FACTOR_REQUIRED);
      }
      if (opts.perms) ctx.require(...opts.perms);

      const result = await handler(ctx);
      if (request.method !== "GET") persistSoon();

      if (result instanceof Response) {
        for (const [k, v] of Object.entries(headers)) result.headers.set(k, v);
        return result;
      }
      if (result instanceof Reply) {
        const h = { ...headers, ...result.headers };
        if (result.status === 204 || result.body === null) return new HttpResponse(null, { status: result.status, headers: h });
        return HttpResponse.json(result.body as Record<string, unknown>, { status: result.status, headers: h });
      }
      return HttpResponse.json(result as Record<string, unknown>, { status: 200, headers });
    } catch (e) {
      if (e instanceof ApiFail) {
        if (request.method !== "GET") persistSoon();
        return HttpResponse.json(e.body, { status: e.status, headers });
      }
      if (e instanceof ValidationFailed) return HttpResponse.json({ detail: e.errors }, { status: 422, headers });
      console.error("[mock api]", request.method, request.url, e);
      return HttpResponse.json(
        { detail: "Something went wrong on the server. Quote the reference below if it keeps happening." },
        { status: 500, headers },
      );
    }
  });
}

/* ------------------------------------------------------------- paging */

/** `offset`/`limit` paging (guide 6.7): `{items, total}`; rows are mapped after slicing. */
export function page<T, R>(ctx: Ctx, rows: T[], view: (row: T) => R): Page<R> {
  const offset = queryInt(ctx.query, "offset", 0, 0, Number.MAX_SAFE_INTEGER);
  const limit = queryInt(ctx.query, "limit", 50, 1, 200);
  return { items: rows.slice(offset, offset + limit).map(view), total: rows.length };
}
