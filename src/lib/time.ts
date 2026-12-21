import { config } from "@/config";

/**
 * Everything is displayed in the hospital's time zone, never the browser's (guide 6.9).
 * The zone starts from configuration and is updated whenever a response reports it.
 */
let hospitalZone = config.hospitalTimeZone;
const listeners = new Set<() => void>();

export function getHospitalZone(): string {
  return hospitalZone;
}

export function setHospitalZone(zone: string | null | undefined) {
  if (!zone || zone === hospitalZone) return;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
  } catch {
    return;
  }
  hospitalZone = zone;
  listeners.forEach((l) => l());
}

export function subscribeHospitalZone(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(opts: Intl.DateTimeFormatOptions, zone = hospitalZone) {
  const key = zone + JSON.stringify(opts);
  let f = fmtCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(config.locale, { ...opts, timeZone: zone });
    fmtCache.set(key, f);
  }
  return f;
}

/** YYYY-MM-DD of an instant, in the hospital's zone. */
export function hospitalDayOf(instant: Date | string = new Date()): string {
  const d = typeof instant === "string" ? new Date(instant) : instant;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: hospitalZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/**
 * The hospital's today computed from the clock. Prefer a server-reported `today`/`date`
 * when one is at hand (dashboard, queue); this is the fallback.
 */
export function hospitalToday(): string {
  return hospitalDayOf(new Date());
}

/** Minutes the hospital's zone is ahead of UTC at an instant. */
function zoneOffsetMinutes(ms: number, zone = hospitalZone): number {
  const name =
    new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" })
      .formatToParts(new Date(ms))
      .find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name);
  return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : 0;
}

/**
 * A wall-clock day and time in the hospital ("2030-01-07", "09:05") as an ISO instant
 * with the hospital's offset, for fields the API wants with one (`measured_at`,
 * `born_at`, `signed_at`).
 */
export function hospitalInstant(day: string, hhmm: string): string {
  const naive = Date.parse(`${day}T${hhmm}:00Z`);
  let off = zoneOffsetMinutes(naive);
  const again = zoneOffsetMinutes(naive - off * 60_000);
  if (again !== off) off = again;
  const sign = off < 0 ? "-" : "+";
  const abs = Math.abs(off);
  return `${day}T${hhmm}:00${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

/** The hospital's wall-clock time of an instant, "HH:MM" (24-hour, for time inputs). */
export function hospitalTimeOf(instant: Date | string = new Date()): string {
  const d = typeof instant === "string" ? new Date(instant) : instant;
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: hospitalZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("hour")}:${get("minute")}`;
}

/** Adds whole days to a YYYY-MM-DD string without touching time zones. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  const a = Date.parse(from + "T00:00:00Z");
  const b = Date.parse(to + "T00:00:00Z");
  return Math.round((b - a) / 86_400_000);
}

export function firstOfMonth(day: string): string {
  return day.slice(0, 8) + "01";
}

/** "09:15" */
export function formatTime(iso: string | null | undefined): string {
  if (!iso) return "";
  return fmt({ hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
}

/** "Mon 7 Jan 2030, 09:15" */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  return fmt({
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

/** Formats a YYYY-MM-DD hospital day. Dates carry no zone, so format them in UTC. */
export function formatDay(day: string | null | undefined, style: "short" | "long" = "short"): string {
  if (!day) return "";
  const d = new Date(day + "T00:00:00Z");
  const opts: Intl.DateTimeFormatOptions =
    style === "long"
      ? { weekday: "long", day: "numeric", month: "long", year: "numeric" }
      : { day: "numeric", month: "short", year: "numeric" };
  return fmt(opts, "UTC").format(d);
}

export function formatWeekdayDay(day: string): string {
  return fmt({ weekday: "short", day: "numeric", month: "short" }, "UTC").format(
    new Date(day + "T00:00:00Z"),
  );
}

/** "14:05" ticking clock text in the hospital zone. */
export function hospitalClock(now = new Date()): { day: string; time: string } {
  return {
    day: fmt({ weekday: "short", day: "numeric", month: "short" }).format(now),
    time: fmt({ hour: "2-digit", minute: "2-digit", hour12: false }).format(now),
  };
}

export function zoneShortName(zone = hospitalZone): string {
  const city = zone.split("/").pop() ?? zone;
  return city.replace(/_/g, " ");
}

/** A YYYY-MM-DD string that is a real calendar day between 1900 and 2999 (guide 8). */
export function isValidDay(v: string | null | undefined): boolean {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(v + "T00:00:00Z");
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v && v >= "1900-01-01" && v <= "2999-12-31";
}

/** Whole years and months from a birth date to a hospital day; null if either is unusable. */
export function ageOn(dob: string | null | undefined, today: string): { years: number; months: number } | null {
  if (!dob || !isValidDay(dob) || !isValidDay(today) || dob > today) return null;
  const [y1, m1, d1] = dob.split("-").map(Number);
  const [y2, m2, d2] = today.split("-").map(Number);
  let months = (y2 - y1) * 12 + (m2 - m1);
  if (d2 < d1) months -= 1;
  return { years: Math.floor(months / 12), months };
}

/**
 * "34 years", "14 months", "Under 1 month"; with " (estimated)" when the birth date is.
 * Uses the API's `age` when given, else works it out from `date_of_birth`.
 */
export function ageText(
  p: { age?: number | null; date_of_birth?: string | null; dob_is_estimated?: boolean | null },
  today: string,
): string | null {
  const exact = ageOn(p.date_of_birth, today);
  let text: string | null = null;
  if (exact && exact.years < 2) {
    text = exact.months === 0 ? "Under 1 month" : exact.months === 1 ? "1 month" : `${exact.months} months`;
  } else {
    const years = p.age ?? exact?.years ?? null;
    if (years !== null) text = years === 1 ? "1 year" : `${years} years`;
  }
  return text && p.dob_is_estimated ? `${text} (estimated)` : text;
}

export const WEEKDAYS = [
  { value: 1, label: "Monday", short: "Mon" },
  { value: 2, label: "Tuesday", short: "Tue" },
  { value: 3, label: "Wednesday", short: "Wed" },
  { value: 4, label: "Thursday", short: "Thu" },
  { value: 5, label: "Friday", short: "Fri" },
  { value: 6, label: "Saturday", short: "Sat" },
  { value: 7, label: "Sunday", short: "Sun" },
] as const;
