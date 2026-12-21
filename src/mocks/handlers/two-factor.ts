/**
 * Two-factor login (guide 3.1): set-up with an authenticator app, recovery codes, the
 * code step of a login, turning it off, and an administrator's reset. Codes are real
 * TOTP (`lib/totp.ts`); `__mockApi.totp(email)` prints the current one.
 */
import type { TwoFactorChallenge, TwoFactorSetup, TwoFactorStatus } from "@/api/types";
import { config } from "@/config";
import { audit, permissionsOf, personRef } from "../domain";
import { badRequest, conflict, fail, unauthorized } from "../lib/errors";
import { noContent, route, type Ctx } from "../lib/http";
import { randomHex } from "../lib/random";
import { nowIso } from "../lib/time";
import { matchingStep, newSecret, placeholderQrSvg, provisioningUri } from "../lib/totp";
import { Validator } from "../lib/validate";
import { auth, db, type UserRow } from "../store";
import { issueTokens, revokeUser } from "./auth";
import { auditCtx, requireCanManage } from "./guards";

const ALREADY_ON = "Two-factor login is already on";
const NOT_ON = "Two-factor login is off for this account";
const NOT_SET_UP = "Start the set-up first";
const WRONG_CODE = "That code isn't right";
const WRONG_PASSWORD = "Current password is incorrect";
const INVALID_CODE = "Invalid code";
const CHALLENGE_EXPIRED = "This sign-in has expired; enter your password again";
const NOT_YOURSELF = "You can't reset your own two-factor login; turn it off with a code instead";
const LOCKED = "Too many wrong codes. Try again later.";

const CHALLENGE_TTL_S = 300;
const MAX_FAILURES = 5;
const FAILURE_WINDOW_MS = 15 * 60_000;

/** Login challenges, in memory: they last five minutes and work once. */
const challenges = new Map<string, { user_id: string; expires_at: number; spent: boolean }>();
const failures = new Map<string, number[]>();

/** Whether the hospital's rule applies to this account: staff (any permission). */
export function twoFactorRequiredFor(user: UserRow) {
  return !!auth.twoFactorRequired && permissionsOf(user).size > 0;
}

/** Login step one, for an account with it on. */
export function startChallenge(user: UserRow): TwoFactorChallenge {
  const challenge = `mock-2fa.${randomHex(24)}`;
  challenges.set(challenge, { user_id: user.id, expires_at: Date.now() + CHALLENGE_TTL_S * 1000, spent: false });
  return { two_factor_required: true, challenge, expires_in: CHALLENGE_TTL_S };
}

/** Backend `_code`: six digits, or a recovery code in any case with dash and spaces optional. */
function normaliseCode(v: Validator, field = "code"): string | null {
  const raw = v.str(field, { required: true, min: 6, max: 20, trim: false });
  if (raw === undefined || raw === null) return null;
  const compact = raw.replace(/\s/g, "");
  if (/^\d{6}$/.test(compact)) return compact;
  const letters = compact.replace(/-/g, "").toLowerCase();
  if (/^[a-z2-7]{10}$/.test(letters)) return `${letters.slice(0, 5)}-${letters.slice(5)}`;
  v.push("value_error", [field], "Value error, must be the 6-digit code from your app, or a recovery code", raw);
  return null;
}

function requireNotLocked(user: UserRow) {
  const recent = (failures.get(user.id) ?? []).filter((t) => t > Date.now() - FAILURE_WINDOW_MS);
  failures.set(user.id, recent);
  if (recent.length >= MAX_FAILURES) throw fail(429, LOCKED);
}

function failed(user: UserRow) {
  failures.set(user.id, [...(failures.get(user.id) ?? []), Date.now()]);
}

async function acceptTotp(user: UserRow, code: string): Promise<boolean> {
  if (!user.totp_secret) return false;
  const step = await matchingStep(user.totp_secret, code);
  if (step === null || (user.totp_last_step ?? -1) >= step) return false;
  user.totp_last_step = step;
  return true;
}

/** "totp" or "recovery" when the code is good (and now spent). */
async function acceptCode(user: UserRow, code: string): Promise<"totp" | "recovery" | null> {
  if (code.includes("-")) {
    const left = user.recovery_codes ?? [];
    if (!left.includes(code)) return null;
    user.recovery_codes = left.filter((c) => c !== code);
    return "recovery";
  }
  return (await acceptTotp(user, code)) ? "totp" : null;
}

function requirePassword(user: UserRow, password: string | null | undefined) {
  if (!password || password !== user.password) throw badRequest(WRONG_PASSWORD);
}

async function requirePasswordAndCode(user: UserRow, password: string | null | undefined, code: string | null) {
  requirePassword(user, password);
  if (!user.two_factor_enabled) throw badRequest(NOT_ON);
  requireNotLocked(user);
  const method = code ? await acceptCode(user, code) : null;
  if (!method) {
    failed(user);
    throw badRequest(WRONG_CODE);
  }
  failures.delete(user.id);
  return method;
}

function newRecoveryCodes(user: UserRow): string[] {
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  const codes = Array.from({ length: 10 }, () => {
    const b = new Uint8Array(10);
    crypto.getRandomValues(b);
    const s = [...b].map((x) => alphabet[x & 31]).join("");
    return `${s.slice(0, 5)}-${s.slice(5)}`;
  });
  user.recovery_codes = codes;
  return codes;
}

function clear(user: UserRow) {
  user.totp_secret = null;
  user.totp_last_step = null;
  user.two_factor_enabled_at = null;
  user.two_factor_enabled = false;
  user.recovery_codes = [];
}

export const twoFactorHandlers = [
  route(
    "post",
    "/auth/login/2fa",
    async (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const challenge = v.str("challenge", { required: true, min: 1, max: 1024 });
      const code = normaliseCode(v);
      v.done();
      const row = challenges.get(challenge!);
      const user = row ? db.users.find((u) => u.id === row.user_id) : undefined;
      if (!row || !user || row.spent || row.expires_at < Date.now() || !user.is_active || !user.two_factor_enabled) {
        throw unauthorized(CHALLENGE_EXPIRED);
      }
      requireNotLocked(user);
      const method = await acceptCode(user, code!);
      if (!method) {
        failed(user);
        throw unauthorized(INVALID_CODE);
      }
      failures.delete(user.id);
      row.spent = true;
      audit({ actor: personRef(user), action: "auth.login", resource_type: "user", resource_id: user.id, request_id: ctx.requestId, details: { two_factor: method } });
      return issueTokens(user.id);
    },
    { public: true, noStore: true },
  ),

  route(
    "get",
    "/auth/2fa",
    (ctx: Ctx): TwoFactorStatus => ({
      enabled: ctx.user.two_factor_enabled,
      enabled_at: ctx.user.two_factor_enabled_at ?? null,
      recovery_codes_left: ctx.user.two_factor_enabled ? (ctx.user.recovery_codes ?? []).length : 0,
      required: twoFactorRequiredFor(ctx.user),
    }),
    { noStore: true },
  ),

  route(
    "post",
    "/auth/2fa/setup",
    (ctx: Ctx): TwoFactorSetup => {
      const v = new Validator(ctx.body);
      const password = v.str("password", { required: true, min: 1, max: 128, trim: false });
      v.done();
      requirePassword(ctx.user, password);
      if (ctx.user.two_factor_enabled) throw conflict(ALREADY_ON);
      const secret = newSecret();
      ctx.user.totp_secret = secret;
      ctx.user.totp_last_step = null;
      auditCtx(ctx, { action: "auth.two_factor_setup_started", resource_type: "user", resource_id: ctx.user.id });
      return { secret, otpauth_uri: provisioningUri(secret, ctx.user.email, config.hospitalName), qr_svg: placeholderQrSvg() };
    },
    { noStore: true },
  ),

  route(
    "post",
    "/auth/2fa/enable",
    async (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const raw = v.str("code", { required: true, min: 6, max: 12, trim: false });
      const code = raw?.replace(/\s/g, "") ?? "";
      if (raw && !/^\d{6}$/.test(code)) v.push("value_error", ["code"], "Value error, must be the 6-digit code from your app", raw);
      v.done();
      const user = ctx.user;
      if (user.two_factor_enabled) throw conflict(ALREADY_ON);
      if (!user.totp_secret) throw badRequest(NOT_SET_UP);
      requireNotLocked(user);
      if (!(await acceptTotp(user, code))) {
        failed(user);
        throw badRequest(WRONG_CODE);
      }
      failures.delete(user.id);
      user.two_factor_enabled = true;
      user.two_factor_enabled_at = nowIso();
      const codes = newRecoveryCodes(user);
      revokeUser(user.id);
      auditCtx(ctx, { action: "auth.two_factor_enabled", resource_type: "user", resource_id: user.id });
      return { codes };
    },
    { noStore: true },
  ),

  route(
    "post",
    "/auth/2fa/recovery-codes",
    async (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const password = v.str("password", { required: true, min: 1, max: 128, trim: false });
      const code = normaliseCode(v);
      v.done();
      const method = await requirePasswordAndCode(ctx.user, password, code);
      const codes = newRecoveryCodes(ctx.user);
      auditCtx(ctx, { action: "auth.recovery_codes_replaced", resource_type: "user", resource_id: ctx.user.id, details: { two_factor: method } });
      return { codes };
    },
    { noStore: true },
  ),

  route(
    "post",
    "/auth/2fa/disable",
    async (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const password = v.str("password", { required: true, min: 1, max: 128, trim: false });
      const code = normaliseCode(v);
      v.done();
      await requirePasswordAndCode(ctx.user, password, code);
      clear(ctx.user);
      revokeUser(ctx.user.id);
      auditCtx(ctx, { action: "auth.two_factor_disabled", resource_type: "user", resource_id: ctx.user.id });
      return noContent();
    },
    { noStore: true },
  ),

  route(
    "post",
    "/users/:userId/2fa/reset",
    (ctx: Ctx) => {
      const target = db.users.find((u) => u.id === ctx.params.userId);
      if (!target) throw fail(404, "User not found");
      if (target.id === ctx.user.id) throw badRequest(NOT_YOURSELF);
      requireCanManage(ctx, target);
      if (!target.totp_secret && !target.two_factor_enabled) throw badRequest(NOT_ON);
      clear(target);
      revokeUser(target.id);
      failures.delete(target.id);
      auditCtx(ctx, { action: "auth.two_factor_reset", resource_type: "user", resource_id: target.id });
      return noContent();
    },
    { perms: ["users:manage"] },
  ),
];
