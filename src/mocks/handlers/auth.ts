/**
 * Auth (guide 3.1 and 4). Tokens are opaque random strings mapped to users; access tokens
 * live 900 s, refresh tokens work once (a reused one revokes its whole login).
 *
 * Demo links: forgot-password and invitations print a link to the browser console. The
 * reset endpoint accepts those tokens, and also the literal token "demo".
 */
import type { TokenPair, Uuid } from "@/api/types";
import { audit, personRef } from "../domain";
import { badRequest, conflict, forbidden, unauthorized } from "../lib/errors";
import { accepted, created, noContent, route, type Ctx } from "../lib/http";
import { randomHex, uuid } from "../lib/random";
import { nowIso } from "../lib/time";
import { Validator } from "../lib/validate";
import { auth, db, type UserRow } from "../store";
import { userView } from "../views";
import { startChallenge } from "./two-factor";

const ACCESS_TTL_S = 900;
const REFRESH_TTL_MS = 7 * 86_400_000;
const RESET_FAILED = "This link is invalid or has expired. Please request a new one.";

export function issueTokens(userId: Uuid, family = randomHex(8)): TokenPair {
  const access = `mock-access.${randomHex(24)}`;
  const refresh = `mock-refresh.${randomHex(32)}`;
  auth.access[access] = { user_id: userId, family, expires_at: Date.now() + ACCESS_TTL_S * 1000 };
  auth.refresh[refresh] = { user_id: userId, family, used: false, expires_at: Date.now() + REFRESH_TTL_MS };
  return { access_token: access, refresh_token: refresh, token_type: "bearer", expires_in: ACCESS_TTL_S };
}

function revokeFamily(family: string) {
  for (const [k, v] of Object.entries(auth.access)) if (v.family === family) delete auth.access[k];
  for (const [k, v] of Object.entries(auth.refresh)) if (v.family === family) delete auth.refresh[k];
}

/** Ends every session of a user (logout-all, password change, deactivation). */
export function revokeUser(userId: Uuid) {
  for (const [k, v] of Object.entries(auth.access)) if (v.user_id === userId) delete auth.access[k];
  for (const [k, v] of Object.entries(auth.refresh)) if (v.user_id === userId) delete auth.refresh[k];
}

/**
 * Demo link tokens carry the user id (so they survive a page reload):
 * "demo-invite.<user id>" works while the invitation is pending, "demo-reset.<user id>"
 * while the account is active.
 */
export function demoLink(user: UserRow, page: "accept-invite" | "reset-password") {
  const token = `demo-${page === "accept-invite" ? "invite" : "reset"}.${user.id}`;
  if (typeof window !== "undefined") {
    console.info(`[mock api] ${page === "accept-invite" ? "Invitation" : "Password reset"} link for ${user.email}: ${window.location.origin}/${page}#token=${token}`);
  }
}

const findByEmail = (email: string) => db.users.find((u) => u.email === email.toLowerCase());

export const authHandlers = [
  route(
    "post",
    "/auth/login",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const email = v.str("email", { required: true, min: 1, max: 254 });
      const password = v.str("password", { required: true, min: 1, max: 128, trim: false });
      v.done();
      const user = findByEmail(email!);
      if (!user || !user.password || user.password !== password) {
        audit({ actor: null, action: "auth.login_failed", details: { email: email!.toLowerCase() }, request_id: ctx.requestId });
        throw unauthorized("Incorrect email or password");
      }
      if (!user.is_active) throw forbidden("Account disabled");
      if (!user.email_verified) throw forbidden("Email not verified");
      // Guide 3.1: with two-factor login on, the password only earns a challenge.
      if (user.two_factor_enabled) return startChallenge(user);
      audit({ actor: personRef(user), action: "auth.login", resource_type: "user", resource_id: user.id, request_id: ctx.requestId });
      return issueTokens(user.id);
    },
    { public: true, noStore: true },
  ),

  route(
    "post",
    "/auth/refresh",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const token = v.str("refresh_token", { required: true, min: 1 });
      v.done();
      const row = auth.refresh[token!];
      if (!row || row.expires_at < Date.now()) throw unauthorized();
      if (row.used) {
        // Replay: treat as theft and end the whole login (guide 4.3).
        revokeFamily(row.family);
        throw unauthorized();
      }
      const user = db.users.find((u) => u.id === row.user_id);
      if (!user || !user.is_active) throw unauthorized();
      row.used = true;
      return issueTokens(user.id, row.family);
    },
    { public: true, noStore: true },
  ),

  route(
    "post",
    "/auth/logout",
    (ctx: Ctx) => {
      const token = typeof ctx.body.refresh_token === "string" ? ctx.body.refresh_token : "";
      const row = auth.refresh[token];
      if (row) {
        for (const [k, v] of Object.entries(auth.refresh)) if (v.family === row.family) delete auth.refresh[k];
      }
      return noContent();
    },
    { public: true, noStore: true },
  ),

  route(
    "post",
    "/auth/logout-all",
    (ctx: Ctx) => {
      revokeUser(ctx.user.id);
      audit({ actor: ctx.actor, action: "auth.logout_all", resource_type: "user", resource_id: ctx.user.id, request_id: ctx.requestId });
      return noContent();
    },
    { noStore: true },
  ),

  route(
    "post",
    "/auth/password/forgot",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const email = v.email("email", { required: true });
      v.done();
      const user = findByEmail(email!);
      if (user && user.is_active) demoLink(user, "reset-password");
      return accepted("If this email has an account, a link to reset the password is on its way.");
    },
    { public: true, noStore: true },
  ),

  route(
    "post",
    "/auth/password/reset",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const token = v.str("token", { required: true, min: 1, max: 512 });
      const password = v.str("new_password", { required: true, min: 8, max: 128, trim: false });
      v.done();
      if (token === "demo") return noContent();
      const m = /^demo-(invite|reset)\.(.+)$/.exec(token!);
      const user = m ? db.users.find((u) => u.id === m[2]) : undefined;
      if (!m || !user || !user.is_active) throw badRequest(RESET_FAILED);
      if (m[1] === "invite" && user.email_verified) throw badRequest(RESET_FAILED);
      user.password = password!;
      user.email_verified = true;
      revokeUser(user.id);
      audit({ actor: personRef(user), action: "auth.password_reset", resource_type: "user", resource_id: user.id, request_id: ctx.requestId });
      return noContent();
    },
    { public: true, noStore: true },
  ),

  route(
    "post",
    "/auth/register",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const email = v.email("email", { required: true });
      const password = v.str("password", { required: true, min: 8, max: 128, trim: false });
      const fullName = v.str("full_name", { min: 1, max: 255 });
      v.done();
      if (findByEmail(email!)) throw conflict("Email already registered");
      const user: UserRow = {
        id: uuid(),
        email: email!,
        full_name: fullName ?? null,
        password: password!,
        role_ids: [],
        is_active: true,
        email_verified: false,
        two_factor_enabled: false,
        created_at: nowIso(),
      };
      db.users.push(user);
      console.info(`[mock api] Verification code for ${user.email}: 123456`);
      return created(userView(user));
    },
    { public: true, noStore: true },
  ),

  route(
    "post",
    "/auth/verify-email",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const email = v.email("email", { required: true });
      const code = v.str("code", { required: true, pattern: /^\d{6}$/ });
      const password = v.str("password", { required: true, min: 1, max: 128, trim: false });
      v.done();
      const user = findByEmail(email!);
      if (!user || user.email_verified || code !== "123456" || user.password !== password) {
        throw badRequest("Invalid or expired verification code");
      }
      user.email_verified = true;
      return { detail: "Email verified. You can sign in now." };
    },
    { public: true, noStore: true },
  ),

  route(
    "post",
    "/auth/verify-email/resend",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      v.email("email", { required: true });
      v.done();
      return accepted("If this email needs verifying, a new code is on its way.");
    },
    { public: true, noStore: true },
  ),
];
