import type { Appointment } from "@/api/types";

/** "12 min", "1 h 05 min" since an instant. */
export function waitedSince(iso: string | null | undefined, now: Date): string | null {
  if (!iso) return null;
  const minutes = Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "under a minute";
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  return `${h} h ${String(minutes % 60).padStart(2, "0")} min`;
}

export function byNumber(a: Appointment, b: Appointment) {
  return (a.queue_number ?? Number.MAX_SAFE_INTEGER) - (b.queue_number ?? Number.MAX_SAFE_INTEGER);
}
