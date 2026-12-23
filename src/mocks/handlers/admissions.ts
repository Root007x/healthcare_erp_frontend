/**
 * Admissions (guide 3.15), as the backend's `admission.py`: admitting to a free bed,
 * moving between beds, cancelling a mistake and discharging, which bills the bed days on
 * one invoice. They hold no clinical text, so reading them isn't audited; changes are.
 */
import type { Admission, AdmissionStatus, BedRef, DischargeOutcome } from "@/api/types";
import { bedDays, byId, createInvoice, deathOf, mustFind, nextNumber, occupantOf, openAdmissionOf, requireAlive, type NewLine } from "../domain";
import { badRequest, conflict } from "../lib/errors";
import { created, page, route, type Ctx } from "../lib/http";
import { uuid } from "../lib/random";
import { nowIso } from "../lib/time";
import { Validator } from "../lib/validate";
import { db, type AdmissionRow, type BedRow, type PatientRow } from "../store";
import { patientRef, staffSummary } from "../views";
import { auditCtx } from "./guards";
import { mergeChecks, mergeTables, recordParts, requireNotMerged } from "./patient-chart";

const OUTCOMES: readonly DischargeOutcome[] = ["recovered", "referred", "left_against_advice", "died"];
export const NOT_ADMITTED = "This patient is no longer admitted";

const newestFirst = (a: AdmissionRow, b: AdmissionRow) => b.admitted_at.localeCompare(a.admitted_at) || a.id.localeCompare(b.id);

recordParts.admissions = (p: PatientRow) => db.admissions.filter((a) => a.patient_id === p.id).sort(newestFirst).map(admissionView);
mergeTables.admissions = () => db.admissions;
mergeChecks.push((duplicate, survivor) => {
  if (openAdmissionOf(duplicate.id) && openAdmissionOf(survivor.id)) {
    throw conflict("Both patients are admitted; discharge or cancel one stay first");
  }
});

function bedRef(bedId: string): BedRef {
  const b = byId(db.beds, bedId)!;
  const w = byId(db.wards, b.ward_id)!;
  return { id: b.id, label: b.label, ward: { id: w.id, name: w.name } };
}

/** The stay the patient's bed counts for; undefined once it has ended. */
const currentStay = (a: AdmissionRow) => a.stays.find((s) => !s.ended_at);

export function admissionView(a: AdmissionRow): Admission {
  const { id, number, status, patient_id, doctor_id, stays } = a;
  const now = currentStay(a);
  return {
    id,
    number,
    status,
    admitted_at: a.admitted_at,
    admitted_by: a.admitted_by,
    discharged_at: a.discharged_at,
    discharged_by: a.discharged_by,
    outcome: a.outcome,
    cancelled_at: a.cancelled_at,
    cancelled_by: a.cancelled_by,
    patient: patientRef(patient_id),
    doctor: staffSummary(doctor_id)!,
    bed: now ? bedRef(now.bed_id) : null,
    stays: stays.map(({ bed_id, ...s }) => ({ ...s, bed: bedRef(bed_id) })),
  };
}

export const getAdmission = (ctx: Ctx) => mustFind(db.admissions, ctx.params.admissionId, "Admission not found");

/** Moves, discharge, cancel, deposits and new ward entries need the patient still in. */
export function requireAdmitted(a: AdmissionRow) {
  const now = currentStay(a);
  if (a.status !== "admitted" || !now) throw badRequest(NOT_ADMITTED);
  return now;
}

function freeBed(bedId: string): BedRow {
  const b = byId(db.beds, bedId);
  if (!b) throw badRequest("Unknown bed");
  if (!b.is_active || !byId(db.wards, b.ward_id)!.is_active) throw badRequest("This bed is no longer in use");
  if (occupantOf(b.id)) throw conflict("This bed is taken");
  return b;
}

/** One line per bed at its daily charge now, even if that service is no longer offered. */
export function bedDayLines(a: AdmissionRow, untilIso: string): NewLine[] {
  return bedDays(a, untilIso).map(({ bed_id, days }) => {
    const b = byId(db.beds, bed_id)!;
    const s = byId(db.services, b.service_id)!;
    return {
      service_id: s.id,
      medicine_id: null,
      description: `${s.name}, bed ${b.label}`.slice(0, 200),
      quantity: days,
      unit_price: s.price,
      category: s.category,
    };
  });
}

export const admissionHandlers = [
  route(
    "get",
    "/admissions",
    (ctx: Ctx) => {
      const q = (k: string) => ctx.query.get(k);
      const [status, patient, doctor, ward] = [q("status") as AdmissionStatus | null, q("patient_id"), q("doctor_id"), q("ward_id")];
      const rows = db.admissions
        .filter(
          (a) =>
            (!status || a.status === status) &&
            (!patient || a.patient_id === patient) &&
            (!doctor || a.doctor_id === doctor) &&
            (!ward || a.stays.some((s) => !s.ended_at && byId(db.beds, s.bed_id)!.ward_id === ward)),
        )
        .sort(newestFirst);
      return page(ctx, rows, admissionView);
    },
    { perms: ["admissions:read"] },
  ),

  route(
    "post",
    "/admissions",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const patientId = v.uuid("patient_id", { required: true });
      const doctorId = v.uuid("doctor_id", { required: true });
      const bedId = v.uuid("bed_id", { required: true });
      v.done();
      const p = byId(db.patients, patientId!);
      if (!p) throw badRequest("Unknown patient");
      requireNotMerged(p);
      requireAlive(p.id);
      if (openAdmissionOf(p.id)) throw conflict("This patient is already admitted");
      const doctor = byId(db.staff, doctorId!);
      if (!doctor || doctor.staff_type !== "doctor") throw badRequest("Unknown doctor");
      if (!doctor.is_active) throw badRequest("This doctor is deactivated");
      const bed = freeBed(bedId!);
      const now = nowIso();
      const a: AdmissionRow = {
        id: uuid(),
        number: nextNumber("admission"),
        status: "admitted",
        patient_id: p.id,
        doctor_id: doctor.id,
        admitted_at: now,
        admitted_by: ctx.actor,
        discharged_at: null,
        discharged_by: null,
        outcome: null,
        cancelled_at: null,
        cancelled_by: null,
        stays: [{ bed_id: bed.id, started_at: now, ended_at: null, started_by: ctx.actor }],
        deposits: [],
        deposit_refunds: [],
        notes: [],
        fluids: [],
        orders: [],
        summary: null,
      };
      db.admissions.push(a);
      auditCtx(ctx, {
        action: "admission.admitted",
        resource_type: "admission",
        resource_id: a.id,
        patient_id: p.id,
        details: { number: a.number, ward: byId(db.wards, bed.ward_id)!.name, bed: bed.label },
      });
      return created(admissionView(a));
    },
    { perms: ["admissions:manage"] },
  ),

  route("get", "/admissions/:admissionId", (ctx: Ctx) => admissionView(getAdmission(ctx)), { perms: ["admissions:read"] }),

  route(
    "post",
    "/admissions/:admissionId/move",
    (ctx: Ctx) => {
      const a = getAdmission(ctx);
      const v = new Validator(ctx.body);
      const bedId = v.uuid("bed_id", { required: true });
      v.done();
      const now = requireAdmitted(a);
      if (now.bed_id === bedId) throw badRequest("The patient is already in this bed");
      const bed = freeBed(bedId!);
      const at = nowIso();
      now.ended_at = at;
      a.stays.push({ bed_id: bed.id, started_at: at, ended_at: null, started_by: ctx.actor });
      auditCtx(ctx, {
        action: "admission.moved",
        resource_type: "admission",
        resource_id: a.id,
        patient_id: a.patient_id,
        details: { number: a.number, from_bed: byId(db.beds, now.bed_id)!.label, to_bed: bed.label },
      });
      return admissionView(a);
    },
    { perms: ["admissions:manage"] },
  ),

  route(
    "post",
    "/admissions/:admissionId/cancel",
    (ctx: Ctx) => {
      const a = getAdmission(ctx);
      const now = requireAdmitted(a);
      if (a.deposits.length || db.invoices.some((i) => i.admission_id === a.id)) {
        throw badRequest("Only an admission with nothing billed or deposited can be cancelled");
      }
      const at = nowIso();
      now.ended_at = at;
      Object.assign(a, { status: "cancelled", cancelled_at: at, cancelled_by: ctx.actor });
      auditCtx(ctx, { action: "admission.cancelled", resource_type: "admission", resource_id: a.id, patient_id: a.patient_id, details: { number: a.number } });
      return admissionView(a);
    },
    { perms: ["admissions:manage"] },
  ),

  route(
    "post",
    "/admissions/:admissionId/discharge",
    (ctx: Ctx) => {
      const a = getAdmission(ctx);
      const v = new Validator(ctx.body);
      const outcome = v.oneOf("outcome", OUTCOMES, { required: true });
      v.done();
      const now = requireAdmitted(a);
      const died = deathOf(a.patient_id);
      if (outcome === "died" && !died) {
        throw badRequest("Record the death first (a doctor certifies it), then discharge the patient as died");
      }
      if (outcome !== "died" && died) throw badRequest("This patient's death is recorded: discharge them as died");
      const at = nowIso();
      now.ended_at = at;
      const lines = bedDayLines(a, at);
      const inv = createInvoice({ patient_id: a.patient_id, appointment_id: null, admission_id: a.id, lines, issued_by: ctx.actor, at: Date.now() });
      Object.assign(a, { status: "discharged", discharged_at: at, discharged_by: ctx.actor, outcome });
      auditCtx(ctx, {
        action: "admission.discharged",
        resource_type: "admission",
        resource_id: a.id,
        patient_id: a.patient_id,
        details: { number: a.number, outcome, bed_days: lines.reduce((n, l) => n + l.quantity, 0), invoice: inv.number, total: inv.total },
      });
      return admissionView(a);
    },
    { perms: ["admissions:manage"] },
  ),
];
