/**
 * Follow-ups and referrals (guide 3.3, 3.6), as the backend's `follow_up.py` and
 * `referral.py`: both lists are worklists without anything clinical (`appointments:read`,
 * not audited); the referral in full needs `consultations:read` and is audited.
 */
import type { FollowUpState, ReferralState, ReferralUrgency } from "@/api/types";
import { byId, mustFind, referralStateOf } from "../domain";
import { badRequest, forbidden } from "../lib/errors";
import { created, page, route, type Ctx } from "../lib/http";
import { uuid } from "../lib/random";
import { addDays, dayOf, daysBetween, nowIso, today } from "../lib/time";
import { queryDay, Validator } from "../lib/validate";
import { db, type ReferralRow } from "../store";
import { followUpView, referralListedView, referralView } from "../views";
import { getConsultation, requireAuthor } from "./clinical";
import { auditCtx, requireTheDoctor } from "./guards";

const FOLLOW_UP_STATES: readonly FollowUpState[] = ["due", "booked", "attended", "missed"];
const REFERRAL_STATES: readonly ReferralState[] = ["pending", "booked", "seen", "cancelled"];
const URGENCIES: readonly ReferralUrgency[] = ["routine", "urgent"];
const MAX_DAYS = 92;

function stateParam<T extends string>(ctx: Ctx, allowed: readonly T[]): T | null {
  const raw = ctx.query.get("state");
  if (!raw) return null;
  if (!allowed.includes(raw as T)) throw badRequest(`Unknown state: ${raw}`);
  return raw as T;
}

function range(first: string, last: string, what: string) {
  if (first > last) throw badRequest("date_from must not be after date_to");
  if (daysBetween(first, last) >= MAX_DAYS) throw badRequest(`The ${what} list covers at most ${MAX_DAYS} days`);
}

export const getReferral = (id: string) => mustFind(db.referrals, id, "Referral not found");

export const referralHandlers = [
  route(
    "get",
    "/follow-ups",
    (ctx: Ctx) => {
      const t = today();
      const first = queryDay(ctx.query, "date_from") ?? t;
      const last = queryDay(ctx.query, "date_to") ?? addDays(first, 30);
      range(first, last, "follow-up");
      const doctorId = ctx.query.get("doctor_id");
      const state = stateParam(ctx, FOLLOW_UP_STATES);
      const rows = db.consultations
        .map((c) => ({ c, date: c.versions[c.versions.length - 1].follow_up_date }))
        .filter((x): x is { c: (typeof x)["c"]; date: string } => !!x.date && x.date >= first && x.date <= last)
        .filter((x) => !doctorId || byId(db.appointments, x.c.appointment_id)?.doctor_id === doctorId)
        .map((x) => ({ ...x, view: followUpView(x.c, t) }))
        .filter((x) => !state || x.view.state === state)
        .sort((a, b) => a.date.localeCompare(b.date) || a.c.id.localeCompare(b.c.id));
      return page(ctx, rows, (x) => x.view);
    },
    { perms: ["appointments:read"] },
  ),

  route(
    "post",
    "/consultations/:consultationId/referrals",
    (ctx: Ctx) => {
      const c = getConsultation(ctx.params.consultationId);
      requireAuthor(ctx, c, "refer from this consultation");
      const v = new Validator(ctx.body);
      const deptId = v.uuid("to_department_id", { required: true });
      const doctorId = v.uuid("to_doctor_id");
      const urgency = v.oneOf("urgency", URGENCIES, { notNull: true });
      const reason = v.str("reason", { required: true, min: 3, max: 1000 });
      v.done();
      const appt = byId(db.appointments, c.appointment_id)!;
      const dept = byId(db.departments, deptId);
      if (!dept || !dept.is_active) throw badRequest("Unknown or inactive department");
      if (doctorId) {
        if (doctorId === appt.doctor_id) throw badRequest("A doctor can't refer a patient to themselves");
        const doctor = byId(db.staff, doctorId);
        if (!doctor || !doctor.doctor || !doctor.is_active) throw badRequest("Unknown or deactivated doctor");
        if (!doctor.doctor.department_ids.includes(dept.id)) throw badRequest("That doctor doesn't practise in that department");
      }
      const r: ReferralRow = {
        id: uuid(),
        consultation_id: c.id,
        patient_id: appt.patient_id,
        from_doctor_id: appt.doctor_id,
        to_department_id: dept.id,
        to_doctor_id: doctorId ?? null,
        urgency: urgency ?? "routine",
        reason: reason!,
        referred_by: ctx.actor,
        referred_at: nowIso(),
        cancellation: null,
      };
      db.referrals.push(r);
      auditCtx(ctx, {
        action: "referral.made",
        resource_type: "referral",
        resource_id: r.id,
        patient_id: r.patient_id,
        details: { consultation: c.id, to_department: dept.id, to_doctor: r.to_doctor_id, urgency: r.urgency },
      });
      return created(referralView(r));
    },
    { perms: ["consultations:write"] },
  ),

  route(
    "get",
    "/referrals",
    (ctx: Ctx) => {
      const last = queryDay(ctx.query, "date_to") ?? today();
      const first = queryDay(ctx.query, "date_from") ?? addDays(last, -30);
      range(first, last, "referral");
      const toDoctor = ctx.query.get("to_doctor_id");
      const toDept = ctx.query.get("to_department_id");
      const state = stateParam(ctx, REFERRAL_STATES);
      const rows = db.referrals
        .filter((r) => dayOf(r.referred_at) >= first && dayOf(r.referred_at) <= last)
        .filter((r) => {
          if (!toDoctor) return true;
          if (r.to_doctor_id === toDoctor) return true;
          // A department referral booked or seen with them.
          const visit = referralStateOf(r).appointment;
          return !!visit && visit.doctor_id === toDoctor;
        })
        .filter((r) => !toDept || r.to_department_id === toDept)
        .filter((r) => !state || referralStateOf(r).state === state)
        .sort((a, b) => Number(a.urgency !== "urgent") - Number(b.urgency !== "urgent") || a.referred_at.localeCompare(b.referred_at) || a.id.localeCompare(b.id));
      return page(ctx, rows, referralListedView);
    },
    { perms: ["appointments:read"] },
  ),

  route(
    "get",
    "/referrals/:referralId",
    (ctx: Ctx) => {
      const r = getReferral(ctx.params.referralId);
      auditCtx(ctx, { action: "referral.viewed", resource_type: "referral", resource_id: r.id, patient_id: r.patient_id });
      return referralView(r);
    },
    { perms: ["consultations:read"] },
  ),

  route(
    "post",
    "/referrals/:referralId/cancel",
    (ctx: Ctx) => {
      const r = getReferral(ctx.params.referralId);
      const v = new Validator(ctx.body);
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      v.done();
      const c = getConsultation(r.consultation_id);
      requireTheDoctor(ctx, byId(db.appointments, c.appointment_id)!.doctor_id, "cancel this referral");
      if (r.referred_by.id !== ctx.user.id) throw forbidden("Only the doctor who made a referral can cancel it");
      if (r.cancellation) throw badRequest("This referral is already cancelled");
      if (referralStateOf(r).state === "seen") throw badRequest("This referral was already seen");
      r.cancellation = { reason: reason!, cancelled_by: ctx.actor, cancelled_at: nowIso() };
      auditCtx(ctx, { action: "referral.cancelled", resource_type: "referral", resource_id: r.id, patient_id: r.patient_id });
      return referralView(r);
    },
    { perms: ["consultations:write"] },
  ),

  route(
    "get",
    "/patients/:patientId/referrals",
    (ctx: Ctx) => {
      const p = mustFind(db.patients, ctx.params.patientId, "Patient not found");
      auditCtx(ctx, { action: "referral.listed", patient_id: p.id });
      return db.referrals
        .filter((r) => r.patient_id === p.id)
        .sort((a, b) => b.referred_at.localeCompare(a.referred_at) || a.id.localeCompare(b.id))
        .map(referralView);
    },
    { perms: ["consultations:read"] },
  ),
];
