/** Weekly schedules, leave and free slots (guide 3.3, 3.12). */
import type { Availability, LeaveClash } from "@/api/types";
import { BOOKING_DAYS_AHEAD, freeSlots, mustFind } from "../domain";
import { badRequest, conflict } from "../lib/errors";
import { created, noContent, route, type Ctx } from "../lib/http";
import { uuid } from "../lib/random";
import { addDays, daysBetween, HOSPITAL_TZ, iso, minutesOf, nowIso, today } from "../lib/time";
import { queryBool, queryDay, Validator } from "../lib/validate";
import { db, type LeaveRow, type ScheduleBlockRow } from "../store";
import { departmentRef, doctorRef, leaveView, scheduleView } from "../views";
import { auditCtx, getDoctor, requireDoctorOr } from "./guards";

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY_NAMES = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export const scheduleHandlers = [
  route("get", "/doctors/:doctorId/schedule", (ctx: Ctx) => {
    const doctor = getDoctor(ctx.params.doctorId);
    requireDoctorOr(ctx, doctor.id, "schedules:read");
    return scheduleView(doctor.id);
  }),

  route(
    "put",
    "/doctors/:doctorId/schedule",
    (ctx: Ctx) => {
      const doctor = getDoctor(ctx.params.doctorId);
      const v = new Validator(ctx.body);
      const list = v.list("blocks", { required: true, max: 50 }) ?? [];
      const blocks: ScheduleBlockRow[] = [];
      list.forEach((raw, i) => {
        const bv = new Validator((raw ?? {}) as Record<string, unknown>, ["body", "blocks", i], v.errors);
        const weekday = bv.int("weekday", { required: true, min: 1, max: 7 });
        const start = bv.str("start_time", { required: true, pattern: HHMM });
        const end = bv.str("end_time", { required: true, pattern: HHMM });
        const slot = bv.int("slot_minutes", { min: 5, max: 240 }) ?? 15;
        const dept = bv.uuid("department_id", { required: true });
        if (start && end && weekday && dept) {
          const len = minutesOf(end) - minutesOf(start);
          if (len <= 0) bv.rule("start_time must be before end_time");
          else if (len % slot !== 0) bv.rule(`The block must be a whole number of ${slot}-minute slots`);
          else blocks.push({ id: uuid(), doctor_id: doctor.id, weekday, start_time: start, end_time: end, slot_minutes: slot, department_id: dept });
        }
      });
      v.done();
      const practice = doctor.doctor?.department_ids ?? [];
      for (const b of blocks) {
        const d = db.departments.find((x) => x.id === b.department_id);
        if (!d || !d.is_active || !practice.includes(b.department_id)) {
          throw badRequest("Each block must be in one of the doctor's active practice departments");
        }
      }
      for (const a of blocks) {
        for (const b of blocks) {
          if (a === b || a.weekday !== b.weekday) continue;
          if (minutesOf(a.start_time) < minutesOf(b.end_time) && minutesOf(b.start_time) < minutesOf(a.end_time)) {
            throw badRequest(
              `Blocks overlap on ${DAY_NAMES[a.weekday]}: ${a.start_time}–${a.end_time} and ${b.start_time}–${b.end_time}`,
            );
          }
        }
      }
      db.schedule = db.schedule.filter((b) => b.doctor_id !== doctor.id).concat(blocks);
      auditCtx(ctx, { action: "schedule.replaced", resource_type: "doctor", resource_id: doctor.id, details: { blocks: blocks.length } });
      return scheduleView(doctor.id);
    },
    { perms: ["schedules:manage"] },
  ),

  route("get", "/doctors/:doctorId/leaves", (ctx: Ctx) => {
    const doctor = getDoctor(ctx.params.doctorId);
    requireDoctorOr(ctx, doctor.id, "schedules:read");
    const all = queryBool(ctx.query, "include_past");
    const t = today();
    return db.leaves
      .filter((l) => l.doctor_id === doctor.id && (all || l.end_date >= t))
      .sort((a, b) => a.start_date.localeCompare(b.start_date))
      .map(leaveView);
  }),

  route(
    "post",
    "/doctors/:doctorId/leaves",
    (ctx: Ctx) => {
      const doctor = getDoctor(ctx.params.doctorId);
      const v = new Validator(ctx.body);
      const start = v.day("start_date", { required: true });
      const end = v.day("end_date", { required: true });
      const reason = v.str("reason", { max: 200 });
      if (start && end && end < start) v.rule("end_date can't be before start_date");
      if (start && end && daysBetween(start, end) > 365) v.rule("Leave can be at most a year long");
      v.done();
      const overlap = db.leaves.find((l) => l.doctor_id === doctor.id && l.start_date <= end! && l.end_date >= start!);
      if (overlap) {
        throw conflict(`This overlaps leave from ${overlap.start_date} to ${overlap.end_date}. Change the dates or cancel that leave first.`);
      }
      const clashes = db.appointments
        .filter(
          (a) =>
            a.doctor_id === doctor.id &&
            a.queue_date >= start! &&
            a.queue_date <= end! &&
            ["scheduled", "checked_in", "in_consultation"].includes(a.status),
        )
        .sort((a, b) => (a.start_at ?? a.created_at).localeCompare(b.start_at ?? b.created_at));
      if (clashes.length) {
        const appointments: LeaveClash[] = clashes.map((a) => ({
          id: a.id,
          patient_number: db.patients.find((p) => p.id === a.patient_id)?.patient_number ?? "",
          queue_date: a.queue_date,
          start_at: a.start_at ?? a.created_at,
        }));
        throw conflict(`The doctor has ${clashes.length} appointment(s) on these days. Reschedule or cancel them first.`, { appointments });
      }
      const leave: LeaveRow = {
        id: uuid(),
        doctor_id: doctor.id,
        start_date: start!,
        end_date: end!,
        reason: reason ?? null,
        created_at: nowIso(),
        created_by: ctx.actor,
      };
      db.leaves.push(leave);
      auditCtx(ctx, { action: "leave.recorded", resource_type: "leave", resource_id: leave.id, details: { doctor_id: doctor.id, start_date: start, end_date: end } });
      return created(leaveView(leave));
    },
    { perms: ["schedules:manage"] },
  ),

  route(
    "delete",
    "/doctors/:doctorId/leaves/:leaveId",
    (ctx: Ctx) => {
      const doctor = getDoctor(ctx.params.doctorId);
      const leave = mustFind(db.leaves, ctx.params.leaveId, "Leave not found");
      if (leave.doctor_id !== doctor.id) throw badRequest("That leave belongs to another doctor");
      if (leave.end_date < today()) throw badRequest("This leave is over and can't be cancelled");
      db.leaves.splice(db.leaves.indexOf(leave), 1);
      auditCtx(ctx, { action: "leave.cancelled", resource_type: "leave", resource_id: leave.id, details: { doctor_id: doctor.id } });
      return noContent();
    },
    { perms: ["schedules:manage"] },
  ),

  route(
    "get",
    "/doctors/:doctorId/availability",
    (ctx: Ctx): Availability => {
      const doctor = getDoctor(ctx.params.doctorId);
      const date = queryDay(ctx.query, "date") ?? today();
      const deptId = ctx.query.get("department_id") || undefined;
      if (!doctor.is_active) throw badRequest("This doctor is deactivated");
      if (date < today()) throw badRequest("Pick today or a later day");
      if (date > addDays(today(), BOOKING_DAYS_AHEAD)) {
        throw badRequest(`Appointments can be booked at most ${BOOKING_DAYS_AHEAD} days ahead`);
      }
      return {
        doctor: doctorRef(doctor.id),
        date,
        timezone: HOSPITAL_TZ,
        slots: freeSlots(doctor.id, date, deptId).map((s) => ({
          start_at: iso(s.start),
          end_at: iso(s.end),
          department: departmentRef(s.department_id),
        })),
      };
    },
    { perms: ["appointments:read"] },
  ),
];
