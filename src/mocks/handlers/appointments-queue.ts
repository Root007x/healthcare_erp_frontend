/** Booking, rescheduling, cancelling, walk-ins, check-in and the day's queue (guide 3.3, 3.4, 7.1). */
import type { AppointmentStatus, Queue } from "@/api/types";
import { addEvent, byId, claimSlot, hasUpcoming, leaveOn, mustFind, nextQueueNumber, referralStateOf, requireAlive } from "../domain";
import { badRequest, conflict, notFound } from "../lib/errors";
import { created, page, route, type Ctx } from "../lib/http";
import { uuid } from "../lib/random";
import { dayOf, iso, nowIso, parseInstant, today } from "../lib/time";
import { queryDay, Validator } from "../lib/validate";
import { db, type AppointmentRow, type ReferralRow } from "../store";
import { appointmentDetailView, appointmentView, doctorRef } from "../views";
import { aStatus, auditCtx, getDoctor, requireDoctorOr } from "./guards";

const STATUSES: readonly AppointmentStatus[] = ["scheduled", "checked_in", "in_consultation", "completed", "cancelled", "no_show"];

const getAppointment = (id: string) => mustFind(db.appointments, id, "Appointment not found");

/** Sort key "by time": slot start, else arrival, else booking. */
const timeKey = (a: AppointmentRow) => a.start_at ?? a.checked_in_at ?? a.created_at;

function bookingParties(patientId: string | null | undefined, doctorId: string | null | undefined, departmentId?: string | null) {
  const patient = byId(db.patients, patientId);
  if (!patient) throw badRequest("Unknown patient");
  requireAlive(patient.id);
  const doctor = byId(db.staff, doctorId);
  if (!doctor || doctor.staff_type !== "doctor" || !doctor.doctor) throw badRequest("Unknown doctor");
  if (!doctor.is_active) throw badRequest("This doctor is deactivated");
  if (departmentId) {
    const dept = byId(db.departments, departmentId);
    if (!dept || !dept.is_active || !doctor.doctor.department_ids.includes(departmentId)) {
      throw badRequest("The doctor doesn't practise in that (active) department");
    }
  }
  return { patient, doctor };
}

/**
 * The follow-up and referral a new visit is for (backend `follow_up_consultation`,
 * `referral_for`): the same patient's, still open, and one upcoming visit at a time.
 */
function visitLinks(patientId: string, doctorId: string, departmentId: string, followUpOf: string | null | undefined, referralId: string | null | undefined) {
  if (followUpOf) {
    const c = byId(db.consultations, followUpOf);
    if (!c) throw badRequest("Unknown consultation");
    if (byId(db.appointments, c.appointment_id)!.patient_id !== patientId) throw badRequest("That consultation is another patient's");
    if (!c.versions[c.versions.length - 1].follow_up_date) throw badRequest("That consultation asks for no follow-up");
    if (db.appointments.some((a) => a.follow_up_of === c.id && a.status === "completed")) throw conflict("This follow-up was already attended");
    if (hasUpcoming((a) => a.follow_up_of === c.id)) throw conflict("This follow-up is already booked");
  }
  if (referralId) {
    const r = byId(db.referrals, referralId);
    if (!r) throw badRequest("Unknown referral");
    if (r.patient_id !== patientId) throw badRequest("That referral is another patient's");
    if (r.cancellation) throw badRequest("This referral was cancelled");
    requireReferralTarget(r, doctorId, departmentId);
    if (referralStateOf(r).state === "seen") throw conflict("This referral was already seen");
    if (hasUpcoming((a) => a.referral_id === r.id)) throw conflict("This referral is already booked");
  }
  return { follow_up_of: followUpOf ?? null, referral_id: referralId ?? null };
}

/** A referral's visit is with the doctor it names (if any), in its department. */
function requireReferralTarget(r: ReferralRow, doctorId: string, departmentId: string) {
  if (r.to_doctor_id && r.to_doctor_id !== doctorId) throw badRequest("This referral is to another doctor");
  if (r.to_department_id !== departmentId) throw badRequest("This referral is to another department");
}

/**
 * Calling order (backend `Appointment.queue_order`): those who weren't there when called
 * last, missed longest ago first; the others urgent first, then by queue number.
 */
function callingOrder(x: AppointmentRow, y: AppointmentRow) {
  const missed = (a: AppointmentRow) => (a.stepped_out_at ? Date.parse(a.stepped_out_at) : 0);
  return missed(x) - missed(y) || Number(!x.urgent) - Number(!y.urgent) || (x.queue_number ?? 0) - (y.queue_number ?? 0);
}

const ALREADY_SEEN = "The doctor already opened a consultation for this patient; complete it instead";

function requireNotOpened(a: AppointmentRow) {
  if (db.consultations.some((c) => c.appointment_id === a.id)) throw badRequest(ALREADY_SEEN);
}

function inConsultation(doctorId: string, day: string) {
  return db.appointments.find((a) => a.doctor_id === doctorId && a.queue_date === day && a.status === "in_consultation");
}

function callIn(ctx: Ctx, a: AppointmentRow) {
  const busy = inConsultation(a.doctor_id, a.queue_date);
  if (busy) throw conflict(`Queue number ${busy.queue_number} is still in consultation; complete it first`);
  a.status = "in_consultation";
  a.stepped_out_at = null;
  a.called_at = nowIso();
  addEvent(a, "called", ctx.actor, Date.now());
  auditCtx(ctx, { action: "appointment.called", resource_type: "appointment", resource_id: a.id, patient_id: a.patient_id, details: { queue_number: a.queue_number } });
  return appointmentView(a);
}

export const appointmentHandlers = [
  route(
    "get",
    "/appointments",
    (ctx: Ctx) => {
      const q = ctx.query;
      const date = queryDay(q, "date");
      const from = queryDay(q, "date_from");
      const to = queryDay(q, "date_to");
      const doctorId = q.get("doctor_id");
      const patientId = q.get("patient_id");
      const statuses = q.getAll("status").flatMap((s) => s.split(",")).filter(Boolean);
      const kind = q.get("kind");
      for (const s of statuses) {
        if (!STATUSES.includes(s as AppointmentStatus)) {
          throw badRequest(`Unknown status: ${s}`);
        }
      }
      const rows = db.appointments
        .filter((a) => !date || a.queue_date === date)
        .filter((a) => !from || a.queue_date >= from)
        .filter((a) => !to || a.queue_date <= to)
        .filter((a) => !doctorId || a.doctor_id === doctorId)
        .filter((a) => !patientId || a.patient_id === patientId)
        .filter((a) => !statuses.length || statuses.includes(a.status))
        .filter((a) => !kind || a.kind === kind)
        // One day: in time order. Otherwise: most recent first.
        .sort((a, b) => (date ? timeKey(a).localeCompare(timeKey(b)) : b.queue_date.localeCompare(a.queue_date) || timeKey(b).localeCompare(timeKey(a))));
      return page(ctx, rows, (a) => appointmentView(a));
    },
    { perms: ["appointments:read"] },
  ),

  route(
    "post",
    "/appointments",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const patientId = v.uuid("patient_id", { required: true });
      const doctorId = v.uuid("doctor_id", { required: true });
      const departmentId = v.uuid("department_id", { required: true });
      const startAt = v.instant("start_at", { required: true });
      const reason = v.str("reason_for_visit", { max: 500 });
      const followUpOf = v.uuid("follow_up_of");
      const referralId = v.uuid("referral_id");
      v.done();
      const { patient, doctor } = bookingParties(patientId, doctorId, departmentId);
      const startMs = parseInstant(startAt)!;
      const slot = claimSlot(doctor, patient.id, startMs, departmentId!);
      const links = visitLinks(patient.id, doctor.id, slot.department_id, followUpOf, referralId);
      const now = Date.now();
      const a: AppointmentRow = {
        id: uuid(),
        patient_id: patient.id,
        doctor_id: doctor.id,
        department_id: slot.department_id,
        kind: "scheduled",
        status: "scheduled",
        queue_date: dayOf(slot.start),
        start_at: iso(slot.start),
        end_at: iso(slot.end),
        queue_number: null,
        urgent: false,
        stepped_out_at: null,
        reason_for_visit: reason ?? null,
        ...links,
        checked_in_at: null,
        called_at: null,
        completed_at: null,
        cancel_reason: null,
        created_at: iso(now),
        events: [],
      };
      addEvent(a, "booked", ctx.actor, now);
      db.appointments.push(a);
      auditCtx(ctx, { action: "appointment.booked", resource_type: "appointment", resource_id: a.id, patient_id: patient.id, details: { start_at: a.start_at } });
      return created(appointmentView(a));
    },
    { perms: ["appointments:manage"] },
  ),

  route(
    "post",
    "/appointments/walk-ins",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const patientId = v.uuid("patient_id", { required: true });
      const doctorId = v.uuid("doctor_id", { required: true });
      const departmentId = v.uuid("department_id", { required: true });
      const reason = v.str("reason_for_visit", { max: 500 });
      const urgent = v.bool("urgent", { notNull: true });
      const followUpOf = v.uuid("follow_up_of");
      const referralId = v.uuid("referral_id");
      v.done();
      const { patient, doctor } = bookingParties(patientId, doctorId, departmentId);
      const t = today();
      if (leaveOn(doctor.id, t)) throw conflict("The doctor is on leave today");
      const already = db.appointments.find(
        (a) => a.doctor_id === doctor.id && a.patient_id === patient.id && a.queue_date === t && (a.status === "checked_in" || a.status === "in_consultation"),
      );
      if (already) throw conflict("The patient is already in this doctor's queue today");
      const links = visitLinks(patient.id, doctor.id, departmentId!, followUpOf, referralId);
      const now = Date.now();
      const a: AppointmentRow = {
        id: uuid(),
        patient_id: patient.id,
        doctor_id: doctor.id,
        department_id: departmentId!,
        kind: "walk_in",
        status: "checked_in",
        queue_date: t,
        start_at: null,
        end_at: null,
        queue_number: nextQueueNumber(doctor.id, t),
        urgent: urgent === true,
        stepped_out_at: null,
        reason_for_visit: reason ?? null,
        ...links,
        checked_in_at: iso(now),
        called_at: null,
        completed_at: null,
        cancel_reason: null,
        created_at: iso(now),
        events: [],
      };
      addEvent(a, "walked_in", ctx.actor, now);
      db.appointments.push(a);
      auditCtx(ctx, { action: "appointment.walk_in", resource_type: "appointment", resource_id: a.id, patient_id: patient.id, details: { queue_number: a.queue_number } });
      return created(appointmentView(a));
    },
    { perms: ["appointments:manage"] },
  ),

  route("get", "/appointments/:appointmentId", (ctx: Ctx) => appointmentDetailView(getAppointment(ctx.params.appointmentId)), {
    perms: ["appointments:read"],
  }),

  route(
    "post",
    "/appointments/:appointmentId/reschedule",
    (ctx: Ctx) => {
      const a = getAppointment(ctx.params.appointmentId);
      const v = new Validator(ctx.body);
      const startAt = v.instant("start_at", { required: true });
      const departmentId = v.uuid("department_id");
      const note = v.str("note", { max: 500 });
      v.done();
      if (a.status !== "scheduled") throw badRequest("Only booked appointments that haven't started can be moved");
      const { doctor } = bookingParties(a.patient_id, a.doctor_id, departmentId ?? a.department_id);
      const slot = claimSlot(doctor, a.patient_id, parseInstant(startAt)!, departmentId ?? undefined, a.id);
      const referral = a.referral_id ? byId(db.referrals, a.referral_id) : undefined;
      if (referral) requireReferralTarget(referral, doctor.id, slot.department_id);
      const from = a.start_at;
      a.start_at = iso(slot.start);
      a.end_at = iso(slot.end);
      a.queue_date = dayOf(slot.start);
      a.department_id = slot.department_id;
      addEvent(a, "rescheduled", ctx.actor, Date.now(), note ?? null, { from_start_at: from, to_start_at: a.start_at });
      auditCtx(ctx, { action: "appointment.rescheduled", resource_type: "appointment", resource_id: a.id, patient_id: a.patient_id, details: { from_start_at: from, to_start_at: a.start_at } });
      return appointmentView(a);
    },
    { perms: ["appointments:manage"] },
  ),

  route(
    "post",
    "/appointments/:appointmentId/cancel",
    (ctx: Ctx) => {
      const a = getAppointment(ctx.params.appointmentId);
      const v = new Validator(ctx.body);
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      v.done();
      if (a.status !== "scheduled" && a.status !== "checked_in") throw badRequest(`${aStatus(a.status)} can't be cancelled`);
      if (a.queue_date < today()) throw badRequest("Past appointments can't be cancelled");
      a.status = "cancelled";
      a.cancel_reason = reason!;
      addEvent(a, "cancelled", ctx.actor, Date.now(), reason!);
      auditCtx(ctx, { action: "appointment.cancelled", resource_type: "appointment", resource_id: a.id, patient_id: a.patient_id });
      return appointmentView(a);
    },
    { perms: ["appointments:manage"] },
  ),

  route(
    "post",
    "/appointments/:appointmentId/check-in",
    (ctx: Ctx) => {
      const a = getAppointment(ctx.params.appointmentId);
      if (a.status !== "scheduled") throw badRequest(`${aStatus(a.status)} can't be checked in`);
      if (a.queue_date !== today()) throw badRequest("Patients can only check in on the day of their appointment");
      requireAlive(a.patient_id);
      a.status = "checked_in";
      a.queue_number = nextQueueNumber(a.doctor_id, a.queue_date);
      a.checked_in_at = nowIso();
      addEvent(a, "checked_in", ctx.actor, Date.now());
      auditCtx(ctx, { action: "appointment.checked_in", resource_type: "appointment", resource_id: a.id, patient_id: a.patient_id, details: { queue_number: a.queue_number } });
      return appointmentView(a);
    },
    { perms: ["appointments:manage"] },
  ),

  route("post", "/appointments/:appointmentId/call", (ctx: Ctx) => {
    const a = getAppointment(ctx.params.appointmentId);
    requireDoctorOr(ctx, a.doctor_id, "appointments:manage");
    if (a.status !== "checked_in" || a.queue_date !== today()) {
      throw badRequest("Only patients waiting in today's queue can be called in");
    }
    return callIn(ctx, a);
  }),

  route("post", "/appointments/:appointmentId/complete", (ctx: Ctx) => {
    const a = getAppointment(ctx.params.appointmentId);
    requireDoctorOr(ctx, a.doctor_id, "appointments:manage");
    if (a.status !== "in_consultation") throw badRequest(`${aStatus(a.status)} can't be completed; call the patient in first`);
    a.status = "completed";
    a.completed_at = nowIso();
    addEvent(a, "completed", ctx.actor, Date.now());
    auditCtx(ctx, { action: "appointment.completed", resource_type: "appointment", resource_id: a.id, patient_id: a.patient_id });
    return appointmentView(a);
  }),

  route("post", "/appointments/:appointmentId/no-show", (ctx: Ctx) => {
    const a = getAppointment(ctx.params.appointmentId);
    requireDoctorOr(ctx, a.doctor_id, "appointments:manage");
    const v = new Validator(ctx.body);
    const note = v.str("note", { max: 500 });
    v.done();
    if (a.status === "in_consultation") requireNotOpened(a);
    else if (a.status !== "scheduled" && a.status !== "checked_in") {
      throw badRequest("Only patients who haven't been seen can be marked no-show");
    }
    if (a.queue_date > today()) throw badRequest("A future appointment can't be a no-show yet; cancel it instead");
    if (a.status === "scheduled" && a.start_at && Date.parse(a.start_at) > Date.now()) {
      throw badRequest("This appointment hasn't started yet; cancel it instead");
    }
    const wasWaiting = a.status !== "scheduled";
    a.status = "no_show";
    addEvent(a, "no_show", ctx.actor, Date.now(), note ?? (wasWaiting ? "Left without being seen" : "Didn't arrive"));
    auditCtx(ctx, { action: "appointment.no_show", resource_type: "appointment", resource_id: a.id, patient_id: a.patient_id });
    return appointmentView(a);
  }),

  /* -------------------------------------------------------------- queue */
  route("get", "/doctors/:doctorId/queue", (ctx: Ctx): Queue => {
    const doctor = getDoctor(ctx.params.doctorId);
    requireDoctorOr(ctx, doctor.id, "appointments:read");
    const date = queryDay(ctx.query, "date") ?? today();
    const day = db.appointments.filter((a) => a.doctor_id === doctor.id && a.queue_date === date);
    const byNumber = (x: AppointmentRow, y: AppointmentRow) => (x.queue_number ?? 9999) - (y.queue_number ?? 9999) || timeKey(x).localeCompare(timeKey(y));
    const current = day.find((a) => a.status === "in_consultation");
    return {
      doctor: doctorRef(doctor.id),
      date,
      waiting: day.filter((a) => a.status === "checked_in").sort(callingOrder).map((a) => appointmentView(a)),
      in_consultation: current ? appointmentView(current) : null,
      done: day.filter((a) => a.status === "completed" || a.status === "no_show").sort(byNumber).map((a) => appointmentView(a)),
    };
  }),

  route("post", "/doctors/:doctorId/queue/next", (ctx: Ctx) => {
    const doctor = getDoctor(ctx.params.doctorId);
    requireDoctorOr(ctx, doctor.id, "appointments:manage");
    const t = today();
    const busy = inConsultation(doctor.id, t);
    if (busy) throw conflict(`Queue number ${busy.queue_number} is still in consultation; complete it first`);
    const next = db.appointments
      .filter((a) => a.doctor_id === doctor.id && a.queue_date === t && a.status === "checked_in")
      .sort(callingOrder)[0];
    if (!next) throw notFound("Nobody is waiting");
    return callIn(ctx, next);
  }),

  /* Guide 3.4: urgent patients, and a called patient who wasn't there. */
  route("put", "/appointments/:appointmentId/priority", (ctx: Ctx) => {
    const a = getAppointment(ctx.params.appointmentId);
    requireDoctorOr(ctx, a.doctor_id, "appointments:manage");
    const v = new Validator(ctx.body);
    const urgent = v.bool("urgent", { required: true, notNull: true });
    v.done();
    if (a.status !== "checked_in") throw badRequest("Only patients waiting in the queue can be marked urgent");
    if (a.queue_date !== today()) throw badRequest("This queue isn't today's");
    const isBack = urgent === true && a.stepped_out_at !== null;
    if (a.urgent === urgent && !isBack) return appointmentView(a);
    a.urgent = urgent!;
    if (urgent) a.stepped_out_at = null;
    addEvent(a, urgent ? "marked_urgent" : "urgency_cleared", ctx.actor, Date.now());
    auditCtx(ctx, { action: urgent ? "appointment.marked_urgent" : "appointment.urgency_cleared", resource_type: "appointment", resource_id: a.id, patient_id: a.patient_id });
    return appointmentView(a);
  }),

  route("post", "/appointments/:appointmentId/back-to-waiting", (ctx: Ctx) => {
    const a = getAppointment(ctx.params.appointmentId);
    requireDoctorOr(ctx, a.doctor_id, "appointments:manage");
    if (a.status !== "in_consultation") throw badRequest("Only a patient who was called in can go back to waiting");
    if (a.queue_date !== today()) throw badRequest("This queue isn't today's");
    requireNotOpened(a);
    a.status = "checked_in";
    a.stepped_out_at = nowIso();
    addEvent(a, "returned_to_queue", ctx.actor, Date.now());
    auditCtx(ctx, { action: "appointment.returned_to_queue", resource_type: "appointment", resource_id: a.id, patient_id: a.patient_id });
    return appointmentView(a);
  }),
];

/** Used by clinical handlers. */
export { getAppointment };
