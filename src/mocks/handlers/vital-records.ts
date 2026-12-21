/**
 * Births and deaths (guide 3.2), as the backend's `vital_record.py`: numbered records,
 * cancelled beside them and recorded anew, never changed. A birth is on the mother's
 * chart; a death is certified by the doctor signed in, and while it stands the patient
 * gets no new visits (`requireAlive` in domain.ts).
 */
import { config } from "@/config";
import type { BirthOutcome, BirthRecord, DeathManner, DeathPlace, DeathRecord, DeliveryMethod, Sex } from "@/api/types";
import { birthOutcomeLabel, deathMannerLabel, deathPlaceLabel, deliveryMethodLabel, sexLabel } from "@/lib/labels";
import { byId, deathOf, linkedStaff, mustFind, nextNumber } from "../domain";
import { badRequest, conflict, forbidden } from "../lib/errors";
import { created, route, type Ctx } from "../lib/http";
import { pdfDocument, pdfResponse, type PdfLine } from "../lib/pdf";
import { uuid } from "../lib/random";
import { dayOf, nowIso, parseInstant } from "../lib/time";
import { Validator } from "../lib/validate";
import { db, type BirthRecordRow, type DeathRecordRow, type PatientRow } from "../store";
import { patientRef } from "../views";
import { staffSummary } from "./consents";
import { auditCtx } from "./guards";
import { mergeChecks, mergeTables, overviewParts, recordParts, requireNotMerged } from "./patient-chart";
import { getPatient } from "./patients";

const OUTCOMES: readonly BirthOutcome[] = ["live_birth", "stillbirth"];
const METHODS: readonly DeliveryMethod[] = ["vaginal", "assisted", "caesarean"];
const SEXES: readonly Sex[] = ["male", "female", "other"];
const PLACES: readonly DeathPlace[] = ["inpatient", "emergency", "outpatient", "dead_on_arrival"];
const MANNERS: readonly DeathManner[] = ["natural", "accident", "suicide", "homicide", "pending_investigation", "undetermined"];
const DAY_MS = 86_400_000;

export function birthView(b: BirthRecordRow): BirthRecord {
  const { attended_by_id, ...rest } = b;
  return { ...rest, attended_by: staffSummary(attended_by_id) };
}

export function deathView(d: DeathRecordRow): DeathRecord {
  const { certified_by_id, ...rest } = d;
  return { ...rest, certified_by: staffSummary(certified_by_id)! };
}

const latest = <T extends { recorded_at: string }>(rows: T[]) => [...rows].sort((a, b) => b.recorded_at.localeCompare(a.recorded_at));
const birthsOf = (patientId: string) => latest(db.births.filter((b) => b.patient_id === patientId));
const deathsOf = (patientId: string) => latest(db.deaths.filter((d) => d.patient_id === patientId));

overviewParts.death = (p: PatientRow) => {
  const d = deathOf(p.id);
  return d ? { id: d.id, number: d.number, died_at: d.died_at } : null;
};
recordParts.births = (p: PatientRow) => birthsOf(p.id).map(birthView);
recordParts.deaths = (p: PatientRow) => deathsOf(p.id).map(deathView);
mergeTables.birth_records = () => db.births;
mergeTables.death_records = () => db.deaths;
mergeChecks.push((duplicate, survivor) => {
  if (deathOf(duplicate.id) && deathOf(survivor.id)) {
    throw conflict("Both patients have a death recorded; cancel the mistaken one first");
  }
  for (const a of db.births.filter((b) => b.patient_id === duplicate.id && !b.cancellation)) {
    const twin = liveTwin(survivor.id, a.birth_order, a.born_at);
    if (twin) throw conflict(`Both patients have the same baby's birth recorded (${twin.number}); cancel the mistaken one first`);
  }
});

function liveTwin(patientId: string, order: number, bornAt: string) {
  const t = parseInstant(bornAt)!;
  return db.births.find(
    (b) =>
      b.patient_id === patientId &&
      b.birth_order === order &&
      !b.cancellation &&
      Math.abs(parseInstant(b.born_at)! - t) < DAY_MS,
  );
}

function requireAfterBirth(p: PatientRow, instant: string) {
  if (!p.date_of_birth || p.dob_is_estimated) return;
  if (dayOf(parseInstant(instant)!) < p.date_of_birth) throw badRequest("That is before the patient's birth date");
}

function requireCertifier(ctx: Ctx) {
  const s = linkedStaff(ctx.user.id);
  if (!s || !s.is_active || s.staff_type !== "doctor" || !s.doctor) {
    throw forbidden("Only a doctor (an active doctor's linked account) can certify a death");
  }
  return s;
}

function future(v: Validator, field: string, value: string | null | undefined) {
  if (value && parseInstant(value)! > Date.now() + 5 * 60_000) {
    v.push("value_error", [field], "Value error, can't be in the future", value);
  }
}

function cause(v: Validator, field: string, required = false) {
  return v.str(field, { required, min: 2, max: 300 });
}

const getBirth = (id: string) => mustFind(db.births, id, "Birth record not found");
const getDeath = (id: string) => mustFind(db.deaths, id, "Death record not found");
const stamp = (i: string) => i.slice(0, 16).replace("T", " ");

export const vitalRecordHandlers = [
  /* ---------------------------------------------------------- births */
  route(
    "get",
    "/patients/:patientId/births",
    (ctx: Ctx) => {
      const p = getPatient(ctx.params.patientId);
      auditCtx(ctx, { action: "birth.listed", resource_type: "patient", resource_id: p.id, patient_id: p.id });
      return birthsOf(p.id).map(birthView);
    },
    { perms: ["vital_records:read"] },
  ),

  route(
    "post",
    "/patients/:patientId/births",
    (ctx: Ctx) => {
      ctx.require("vital_records:read");
      const p = getPatient(ctx.params.patientId);
      const v = new Validator(ctx.body);
      const bornAt = v.instant("born_at", { required: true });
      future(v, "born_at", bornAt);
      const outcome = v.oneOf("outcome", OUTCOMES, { required: true });
      const sex = v.oneOf("sex", SEXES, { required: true });
      const weight = v.int("weight_grams", { required: true, min: 300, max: 7000 });
      const method = v.oneOf("delivery_method", METHODS, { required: true });
      const gestation = v.int("gestation_weeks", { min: 20, max: 45 });
      const order = v.int("birth_order", { min: 1, max: 9, notNull: true }) ?? 1;
      const babyName = v.str("baby_name", { min: 2, max: 100 });
      const fatherName = v.str("father_name", { min: 2, max: 100 });
      const attendedBy = v.uuid("attended_by_id");
      const admissionId = v.uuid("admission_id");
      const notes = v.str("notes", { min: 1, max: 1000 });
      v.done();
      requireNotMerged(p);
      if (attendedBy) {
        const s = byId(db.staff, attendedBy);
        if (!s || !s.is_active || (s.staff_type !== "doctor" && s.staff_type !== "nurse")) {
          throw badRequest("Who attended must be an active doctor or nurse");
        }
      }
      if (admissionId) throw badRequest("That admission isn't one of this patient's");
      requireAfterBirth(p, bornAt!);
      const twin = liveTwin(p.id, order, bornAt!);
      if (twin) throw conflict(`This baby's birth is already recorded (${twin.number})`);
      const now = nowIso();
      const row: BirthRecordRow = {
        id: uuid(),
        number: nextNumber("birth"),
        patient_id: p.id,
        born_at: bornAt!,
        outcome: outcome!,
        sex: sex!,
        weight_grams: weight!,
        delivery_method: method!,
        gestation_weeks: gestation ?? null,
        birth_order: order,
        baby_name: babyName ?? null,
        father_name: fatherName ?? null,
        attended_by_id: attendedBy ?? null,
        admission_id: null,
        notes: notes ?? null,
        cancellation: null,
        recorded_by: ctx.actor,
        recorded_at: now,
      };
      db.births.push(row);
      auditCtx(ctx, {
        action: "birth.recorded",
        resource_type: "birth_record",
        resource_id: row.id,
        patient_id: p.id,
        details: { number: row.number, outcome: row.outcome, birth_order: row.birth_order },
      });
      return created(birthView(row));
    },
    { perms: ["births:record"] },
  ),

  route(
    "get",
    "/birth-records/:recordId",
    (ctx: Ctx) => {
      const b = getBirth(ctx.params.recordId);
      auditCtx(ctx, { action: "birth.viewed", resource_type: "birth_record", resource_id: b.id, patient_id: b.patient_id });
      return birthView(b);
    },
    { perms: ["vital_records:read"] },
  ),

  route(
    "get",
    "/birth-records/:recordId/pdf",
    (ctx: Ctx) => {
      const b = birthView(getBirth(ctx.params.recordId));
      const mother = patientRef(b.patient_id);
      const lines: PdfLine[] = [
        { text: config.hospitalName, size: 16, bold: true },
        { text: `Birth notification ${b.number}`, size: 12, gap: 6 },
        ...(b.cancellation ? [{ text: `CANCELLED: ${b.cancellation.reason}`, bold: true, gap: 6 }] : []),
        { text: `Born: ${stamp(b.born_at)}`, gap: 8, rule: true },
        { text: `Outcome: ${birthOutcomeLabel[b.outcome]}`, gap: 4 },
        { text: `Sex: ${sexLabel[b.sex]}    Weight: ${b.weight_grams} g`, gap: 4 },
        { text: `Delivery: ${deliveryMethodLabel[b.delivery_method]}${b.gestation_weeks ? `    Gestation: ${b.gestation_weeks} weeks` : ""}`, gap: 4 },
        ...(b.birth_order > 1 ? [{ text: `Birth order: ${b.birth_order}`, gap: 4 }] : []),
        ...(b.baby_name ? [{ text: `Baby's name: ${b.baby_name}`, gap: 4 }] : []),
        { text: `Mother: ${mother.full_name} (${mother.patient_number})`, gap: 8 },
        ...(b.father_name ? [{ text: `Father: ${b.father_name}`, gap: 4 }] : []),
        ...(b.attended_by ? [{ text: `Attended by: ${b.attended_by.full_name}`, gap: 8 }] : []),
        { text: "Signature: ______________________________", gap: 24 },
      ];
      auditCtx(ctx, { action: "birth.printed", resource_type: "birth_record", resource_id: b.id, patient_id: b.patient_id });
      return pdfResponse(pdfDocument(b.number, lines), `${b.number}.pdf`);
    },
    { perms: ["vital_records:read"] },
  ),

  route(
    "post",
    "/birth-records/:recordId/cancel",
    (ctx: Ctx) => {
      ctx.require("vital_records:read");
      const v = new Validator(ctx.body);
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      v.done();
      const b = getBirth(ctx.params.recordId);
      if (b.cancellation) throw badRequest("This record was already cancelled");
      if (b.recorded_by.id !== ctx.user.id) throw forbidden("Only whoever recorded it can cancel it");
      b.cancellation = { reason: reason!, cancelled_by: ctx.actor, cancelled_at: nowIso() };
      auditCtx(ctx, { action: "birth.cancelled", resource_type: "birth_record", resource_id: b.id, patient_id: b.patient_id, details: { number: b.number } });
      return birthView(b);
    },
    { perms: ["births:record"] },
  ),

  /* ---------------------------------------------------------- deaths */
  route(
    "get",
    "/patients/:patientId/deaths",
    (ctx: Ctx) => {
      const p = getPatient(ctx.params.patientId);
      auditCtx(ctx, { action: "death.listed", resource_type: "patient", resource_id: p.id, patient_id: p.id });
      return deathsOf(p.id).map(deathView);
    },
    { perms: ["vital_records:read"] },
  ),

  route(
    "post",
    "/patients/:patientId/deaths",
    (ctx: Ctx) => {
      ctx.require("vital_records:read");
      const v = new Validator(ctx.body);
      const diedAt = v.instant("died_at", { required: true });
      future(v, "died_at", diedAt);
      const place = v.oneOf("place", PLACES, { required: true });
      const admissionId = v.uuid("admission_id");
      const immediate = cause(v, "immediate_cause", true);
      const due1 = cause(v, "due_to_1");
      const due2 = cause(v, "due_to_2");
      const due3 = cause(v, "due_to_3");
      const other = v.str("other_conditions", { min: 2, max: 500 });
      const manner = v.oneOf("manner", MANNERS, { required: true });
      v.done();
      const doctor = requireCertifier(ctx);
      const p = getPatient(ctx.params.patientId);
      requireNotMerged(p);
      if (admissionId) throw badRequest("That admission isn't one of this patient's");
      requireAfterBirth(p, diedAt!);
      const earlier = deathOf(p.id);
      if (earlier) throw conflict(`This patient's death is already recorded (${earlier.number})`);
      const row: DeathRecordRow = {
        id: uuid(),
        number: nextNumber("death"),
        patient_id: p.id,
        died_at: diedAt!,
        place: place!,
        admission_id: null,
        immediate_cause: immediate!,
        due_to_1: due1 ?? null,
        due_to_2: due2 ?? null,
        due_to_3: due3 ?? null,
        other_conditions: other ?? null,
        manner: manner!,
        certified_by_id: doctor.id,
        cancellation: null,
        recorded_by: ctx.actor,
        recorded_at: nowIso(),
      };
      db.deaths.push(row);
      auditCtx(ctx, {
        action: "death.recorded",
        resource_type: "death_record",
        resource_id: row.id,
        patient_id: p.id,
        details: { number: row.number, place: row.place, manner: row.manner },
      });
      return created(deathView(row));
    },
    { perms: ["deaths:certify"] },
  ),

  route(
    "get",
    "/death-records/:recordId",
    (ctx: Ctx) => {
      const d = getDeath(ctx.params.recordId);
      auditCtx(ctx, { action: "death.viewed", resource_type: "death_record", resource_id: d.id, patient_id: d.patient_id });
      return deathView(d);
    },
    { perms: ["vital_records:read"] },
  ),

  route(
    "get",
    "/death-records/:recordId/pdf",
    (ctx: Ctx) => {
      const d = deathView(getDeath(ctx.params.recordId));
      const p = patientRef(d.patient_id);
      const causes = [d.immediate_cause, d.due_to_1, d.due_to_2, d.due_to_3];
      const lines: PdfLine[] = [
        { text: config.hospitalName, size: 16, bold: true },
        { text: `Medical certificate of cause of death ${d.number}`, size: 12, gap: 6 },
        ...(d.cancellation ? [{ text: `CANCELLED: ${d.cancellation.reason}`, bold: true, gap: 6 }] : []),
        { text: `Deceased: ${p.full_name} (${p.patient_number})`, gap: 8, rule: true },
        { text: `Died: ${stamp(d.died_at)}    Place: ${deathPlaceLabel[d.place]}`, gap: 4 },
        { text: "Part I", bold: true, gap: 10 },
        ...causes.flatMap((c, i) => (c ? [{ text: `(${"abcd"[i]}) ${i ? "due to " : ""}${c}`, gap: 4 }] : [])),
        ...(d.other_conditions ? [{ text: "Part II", bold: true, gap: 10 }, { text: d.other_conditions, gap: 4 }] : []),
        { text: `Manner of death: ${deathMannerLabel[d.manner]}`, gap: 10 },
        { text: `Certified by: ${d.certified_by.full_name}`, gap: 10 },
        { text: "Signature: ______________________________", gap: 24 },
      ];
      auditCtx(ctx, { action: "death.printed", resource_type: "death_record", resource_id: d.id, patient_id: d.patient_id });
      return pdfResponse(pdfDocument(d.number, lines), `${d.number}.pdf`);
    },
    { perms: ["vital_records:read"] },
  ),

  route(
    "post",
    "/death-records/:recordId/cancel",
    (ctx: Ctx) => {
      ctx.require("vital_records:read");
      const v = new Validator(ctx.body);
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      v.done();
      requireCertifier(ctx);
      const d = getDeath(ctx.params.recordId);
      if (d.cancellation) throw badRequest("This record was already cancelled");
      d.cancellation = { reason: reason!, cancelled_by: ctx.actor, cancelled_at: nowIso() };
      auditCtx(ctx, {
        action: "death.cancelled",
        resource_type: "death_record",
        resource_id: d.id,
        patient_id: d.patient_id,
        details: { number: d.number, by_recorder: d.recorded_by.id === ctx.user.id },
      });
      return deathView(d);
    },
    { perms: ["deaths:certify"] },
  ),
];
