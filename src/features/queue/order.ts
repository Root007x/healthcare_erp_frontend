import type { Appointment } from "@/api/types";

export function byNumber(a: Appointment, b: Appointment) {
  return (a.queue_number ?? Number.MAX_SAFE_INTEGER) - (b.queue_number ?? Number.MAX_SAFE_INTEGER);
}
