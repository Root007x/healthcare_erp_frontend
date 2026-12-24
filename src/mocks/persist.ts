/**
 * Keeps the demo usable across page reloads:
 * - the data lives in sessionStorage (per tab, gone when the tab closes, rebuilt when the
 *   hospital day changes so "today" always has activity);
 * - the token tables live in localStorage, like the app's own session, so a reload or a
 *   second tab stays signed in.
 * Every access is wrapped: with storage blocked the mock simply forgets on reload.
 */
import { today } from "./lib/time";
import { auth, db, replaceStore, type AuthStore, type Store } from "./store";

// Bump when row shapes change, so a tab holding data in the old shape seeds afresh.
// v2: invoice lines carry `position` and `medicine_id` (no `id` or `code`).
// v3: invoices carry `void` (no `void_reason`, `voided_at` or `source`); refunds `number`.
// v4: appointments carry `cancel_reason`; their events `event` (no `id` or `type`).
// v5: medical history entries carry `category`; their versions don't.
// v6: staff carry `hire_date` and timestamps; medicines `created_at`, no `manufacturer`;
//     services no `description`.
const DB_PREFIX = "erp.mock.db.";
// v7: the guide's December update: appointments carry `urgent`, `stepped_out_at`,
//     `follow_up_of`, `referral_id`; patients `sms_reminders` and merge fields; invoice
//     lines `id`; payments and refunds `cash_shift_id`; dispensation lines `id`.
// v8: users carry two-factor fields; auditor@ has it on.
// v9: cash shifts and credit notes.
// v10: over-the-counter sales and medicine returns.
// v11: suppliers, purchase orders and deliveries.
// v12: supplier invoices, payments and returns.
// v13: referrals, and visits booked for follow-ups and referrals.
// v14: certificates and referral letters.
// v15: prescription templates.
// v16: vital signs; doctor and nurse hold vitals:read and vitals:write.
// v17: texts sent to patients; an unmerged duplicate patient.
// v18: vaccines, vaccination schedules and doses given.
// v19: consents and refusals.
// v20: births and deaths.
// v21: attachments (rows only: the files stay in memory).
// v22 to v24: the laboratory and imaging.
// v25 to v29: wards, beds, admissions, their deposits and ward care.
// v30: doctors' shares on invoice lines, and their payouts.
// v31: insurers and companies, and patients' policies.
// v32: claims on payers, and what the payers paid.
const DB_KEY = `${DB_PREFIX}v32`;
const AUTH_KEY = "erp.mock.auth.v1";

/**
 * Drops data saved under an older key. Two copies of the store don't fit in the tab's
 * sessionStorage quota, so a stale one would make every save fail.
 */
function dropOldDbKeys() {
  for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
    const key = window.sessionStorage.key(i);
    if (key && key.startsWith(DB_PREFIX) && key !== DB_KEY) window.sessionStorage.removeItem(key);
  }
}

let timer: ReturnType<typeof setTimeout> | null = null;
let warned = false;

function saveDb() {
  timer = null;
  try {
    dropOldDbKeys();
    window.sessionStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch {
    // Storage full or blocked: keep running from memory; a reload starts from a fresh seed.
    if (!warned) console.warn("[mock api] Couldn't save the demo data in sessionStorage; a reload will reset it.");
    warned = true;
  }
}

function saveAuth() {
  try {
    const now = Date.now();
    for (const [k, v] of Object.entries(auth.access)) if (v.expires_at < now) delete auth.access[k];
    for (const [k, v] of Object.entries(auth.refresh)) if (v.expires_at < now) delete auth.refresh[k];
    window.localStorage.setItem(AUTH_KEY, JSON.stringify(auth));
  } catch {
    /* ignore */
  }
}

/**
 * Re-reads the token tables before every authenticated request: the app shares its
 * session across tabs, and another tab's mock may have issued or rotated the tokens.
 */
export function syncAuth() {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(AUTH_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw) as AuthStore;
    auth.access = saved.access ?? {};
    auth.refresh = saved.refresh ?? {};
    auth.twoFactorRequired = saved.twoFactorRequired ?? false;
  } catch {
    /* storage blocked: this tab's memory is the truth */
  }
}

/** Called after every write request. Tokens are saved at once, data shortly after. */
export function persistSoon() {
  if (typeof window === "undefined") return;
  saveAuth();
  if (timer) clearTimeout(timer);
  timer = setTimeout(saveDb, 300);
}

export function flush() {
  if (typeof window === "undefined") return;
  if (timer) clearTimeout(timer);
  saveDb();
  saveAuth();
}

/** Restores today's data saved by this tab. False when there is none (seed instead). */
export function restoreDb(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.sessionStorage.getItem(DB_KEY);
    if (!raw) return false;
    const saved = JSON.parse(raw) as Store;
    if (saved.seededFor !== today() || !Array.isArray(saved.users)) return false;
    replaceStore(saved);
    return true;
  } catch {
    return false;
  }
}

export const restoreAuth = syncAuth;

/** Forget this tab's changes; the next load seeds fresh data. */
export function clearSavedDb() {
  try {
    window.sessionStorage.removeItem(DB_KEY);
  } catch {
    /* ignore */
  }
}
