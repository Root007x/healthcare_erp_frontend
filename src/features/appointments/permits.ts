"use client";

import type { Appointment } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { useHospitalToday, useNow } from "@/lib/hooks";
import { formatTime } from "@/lib/time";

/** `show: false` = never possible for this user/state (hide). `reason` = not right now (disable). */
export interface Permit {
  show: boolean;
  reason?: string;
}

export interface Permits {
  reschedule: Permit;
  checkIn: Permit;
  cancel: Permit;
  noShow: Permit;
  call: Permit;
  complete: Permit;
  /** Called in but not in the room: wait again, behind the others (guide 3.4). */
  backToWaiting: Permit;
  /** Mark urgent, or back to normal order: waiting in today's queue only. */
  priority: Permit;
}

export interface ActionContext {
  /** The hospital's today (the queue's `date` when at hand). */
  today: string;
  now: Date;
  canManage: boolean;
  /** The signed-in account's active doctor id, if any. */
  doctorId: string | null;
}

const HIDE: Permit = { show: false };
const OK: Permit = { show: true };

/** The appointment state machine (guide 7.1) plus the permission rules (guide 5.3). */
export function appointmentPermits(a: Appointment, ctx: ActionContext): Permits {
  const own = !!ctx.doctorId && ctx.doctorId === a.doctor.id;
  // The linked doctor runs their own queue without appointments:manage.
  const canQueue = ctx.canManage || own;
  const isToday = a.queue_date === ctx.today;
  const isPast = a.queue_date < ctx.today;
  const isFuture = a.queue_date > ctx.today;
  const started = a.start_at ? Date.parse(a.start_at) <= ctx.now.getTime() : true;
  const open = a.status === "scheduled" || a.status === "checked_in";
  // Called in, but no consultation opened yet: the server checks that part (400 otherwise).
  const calledIn = a.status === "in_consultation";

  return {
    reschedule:
      a.status === "scheduled" && ctx.canManage && !isPast
        ? started
          ? { show: true, reason: "Only appointments that haven't started can be moved. Cancel it and book again instead." }
          : OK
        : HIDE,
    checkIn:
      a.status === "scheduled" && ctx.canManage && !isPast
        ? isToday
          ? OK
          : { show: true, reason: "Patients can only check in on the day of their appointment." }
        : HIDE,
    cancel: open && ctx.canManage && !isPast ? OK : HIDE,
    noShow:
      (open || calledIn) && canQueue && !isFuture
        ? a.status === "scheduled" && !started
          ? { show: true, reason: `Possible from ${formatTime(a.start_at)}, once the appointment time has passed.` }
          : OK
        : HIDE,
    call:
      a.status === "checked_in" && canQueue
        ? isToday
          ? OK
          : { show: true, reason: "Only patients in today's queue can be called in." }
        : HIDE,
    complete: a.status === "in_consultation" && canQueue ? OK : HIDE,
    backToWaiting: calledIn && canQueue && isToday ? OK : HIDE,
    priority: a.status === "checked_in" && canQueue && isToday ? OK : HIDE,
  };
}

/** Context for screens without a queue response: "today" from the hospital clock. */
export function useActionContext(serverToday?: string | null): ActionContext {
  const { can, doctorId } = useAuth();
  const today = useHospitalToday(serverToday);
  const now = useNow(30_000);
  return { today, now, canManage: can("appointments:manage"), doctorId };
}

/**
 * Completing a visit is one step for the treating doctor; anyone else (front desk, a
 * colleague) confirms first, because it can't be undone.
 */
export function completeNeedsConfirm(a: Pick<Appointment, "doctor">, doctorId: string | null): boolean {
  return doctorId !== a.doctor.id;
}
