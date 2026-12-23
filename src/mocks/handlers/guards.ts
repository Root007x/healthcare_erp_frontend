/** Rules beyond permissions (guide 5.3) shared by several handler files. */
import type { AppointmentStatus, Uuid } from "@/api/types";
import { actingDoctorId, audit, byId, escalationMessage, linkedStaff, missing, permissionsOf, type AuditInput } from "../domain";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import type { Ctx } from "../lib/http";
import { db, type StaffRow, type UserRow } from "../store";

/** True when the caller's linked, active doctor record is this doctor. */
export function isTheDoctor(ctx: Ctx, doctorId: Uuid): boolean {
  return actingDoctorId(ctx.user.id) === doctorId;
}

/** Queue, schedule and leave views/actions: being the doctor, or the permission. */
export function requireDoctorOr(ctx: Ctx, doctorId: Uuid, permission: string) {
  if (isTheDoctor(ctx, doctorId)) return;
  ctx.require(permission);
}

/** Clinical writes: always the appointment's own doctor, even for a super admin. */
export function requireTheDoctor(ctx: Ctx, doctorId: Uuid, what: string) {
  const staff = linkedStaff(ctx.user.id);
  if (staff && staff.staff_type === "doctor" && staff.id === doctorId && !staff.is_active) {
    throw forbidden("Your doctor record is deactivated, so you can't act as the doctor");
  }
  if (!isTheDoctor(ctx, doctorId)) throw forbidden(`Only this appointment's doctor can ${what}`);
}

/** Escalation rule: the caller must hold every permission in `needed`. */
export function requireHolds(ctx: Ctx, needed: Iterable<string>) {
  const lacking = missing(ctx.perms, needed);
  if (lacking.length) throw forbidden(escalationMessage(lacking));
}

/** Managing an account needs every permission that account holds. */
export function requireCanManage(ctx: Ctx, target: UserRow) {
  requireHolds(ctx, permissionsOf(target));
}

export function getDoctor(id: string): StaffRow {
  const s = byId(db.staff, id);
  if (!s || s.staff_type !== "doctor") throw notFound("Doctor not found");
  return s;
}

const STATUS_WORD: Record<AppointmentStatus, string> = {
  scheduled: "booked",
  checked_in: "checked-in",
  in_consultation: "in-consultation",
  completed: "completed",
  cancelled: "cancelled",
  no_show: "no-show",
};

/** "A completed appointment" / "An in-consultation appointment". */
export function aStatus(status: AppointmentStatus) {
  const w = STATUS_WORD[status];
  return `${/^[aeiou]/.test(w) ? "An" : "A"} ${w} appointment`;
}

/** Audit with the request's actor and id filled in. */
export function auditCtx(ctx: Ctx, e: Omit<AuditInput, "actor" | "request_id">) {
  audit({ ...e, actor: ctx.actor, request_id: ctx.requestId });
}

/** A consent, birth or death may name a stay, but only one of its patient's. */
export function requireAdmissionOf(patientId: string, admissionId: string | null | undefined) {
  if (admissionId && byId(db.admissions, admissionId)?.patient_id !== patientId) {
    throw badRequest("That admission isn't one of this patient's");
  }
}

/**
 * Refuses a change to a versioned record that isn't based on its latest version
 * (backend `_require_based_on`): a 409 with `current_version`.
 */
export function requireBasedOn(current: number, based: number, noun: string) {
  if (based === current) return;
  throw conflict(`This ${noun} has changed since version ${based}; it is now at version ${current}. Reload it and try again.`, {
    current_version: current,
  });
}
