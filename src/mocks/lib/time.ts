/**
 * Hospital-time helpers for the mock API. The demo hospital is in Asia/Dhaka, which is
 * UTC+06:00 all year (no daylight saving), so a fixed offset is exact.
 */

export const HOSPITAL_TZ = "Asia/Dhaka";
const OFFSET_MS = 6 * 60 * 60 * 1000;
const OFFSET = "+06:00";
const DAY_MS = 86_400_000;

/** "2030-01-07T09:00:00+06:00" for an epoch-ms instant. */
export function iso(ms: number): string {
  return new Date(ms + OFFSET_MS).toISOString().slice(0, 19) + OFFSET;
}

export function nowIso(): string {
  return iso(Date.now());
}

/** Hospital day (YYYY-MM-DD) of an instant (epoch ms or ISO string). */
export function dayOf(instant: number | string): string {
  const ms = typeof instant === "string" ? Date.parse(instant) : instant;
  return new Date(ms + OFFSET_MS).toISOString().slice(0, 10);
}

export function today(): string {
  return dayOf(Date.now());
}

export function addDays(day: string, n: number): string {
  const ms = Date.parse(`${day}T00:00:00Z`) + n * DAY_MS;
  return new Date(ms).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** 1 = Monday ... 7 = Sunday (the API's weekday numbering). */
export function weekdayOf(day: string): number {
  const d = new Date(`${day}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

/** Epoch ms of a wall-clock time ("09:15") on a hospital day. */
export function at(day: string, hhmm: string): number {
  return Date.parse(`${day}T${hhmm}:00${OFFSET}`);
}

/** "HH:MM" to minutes after midnight. */
export function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function hhmm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Minutes after midnight of an instant, in hospital time. */
export function minutesOfInstant(ms: number): number {
  const d = new Date(ms + OFFSET_MS);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

export const isDay = (s: unknown): s is string =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** A timestamp a client sent: must carry an offset or Z (guide 6.9). */
export function parseInstant(s: unknown): number | null {
  if (typeof s !== "string" || !/(Z|[+-]\d{2}:?\d{2})$/.test(s)) return null;
  const ms = Date.parse(s);
  return Number.isNaN(ms) ? null : ms;
}

/** Whole years between a birth date and today, by the hospital's calendar. */
export function ageOn(dob: string | null, onDay: string = today()): number | null {
  if (!dob) return null;
  const [y, m, d] = dob.split("-").map(Number);
  const [ty, tm, td] = onDay.split("-").map(Number);
  let age = ty - y;
  if (tm < m || (tm === m && td < d)) age--;
  return age;
}
