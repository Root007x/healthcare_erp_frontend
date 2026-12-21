/**
 * Vaccinations (guide 3.2), as the backend's `immunization.py` and
 * `vaccine_catalogue.py`: the vaccine list and schedules (reference data, deactivated
 * never deleted, schedules replaced whole), the doses on a patient's record, and the
 * forecast of when each schedule's doses fall due.
 */
import type {
  AgeStep,
  DueDose,
  ForecastDose,
  Immunization,
  ImmunizationChart,
  Sex,
  ScheduleForecast,
  VaccinationSchedule,
  VaccinationSite,
} from "@/api/types";
import { byId, mustFind } from "../domain";
import { badRequest, conflict, fail, forbidden } from "../lib/errors";
import { created, page, route, type Ctx } from "../lib/http";
import { uuid } from "../lib/random";
import { addDays, daysBetween, nowIso, today } from "../lib/time";
import { queryBool, querySearch, Validator } from "../lib/validate";
import { db, type ImmunizationRow, type PatientRow, type VaccinationScheduleRow } from "../store";
import { auditCtx } from "./guards";
import { mergeTables, overviewParts, recordParts, requireNotMerged } from "./patient-chart";
import { getPatient } from "./patients";

const STEPS: readonly AgeStep[] = ["days", "weeks", "months", "years"];
const SITES: readonly VaccinationSite[] = ["left_arm", "right_arm", "left_thigh", "right_thigh", "oral", "other"];
const SEXES: readonly Sex[] = ["male", "female", "other", "unknown"];
const OVERDUE_DAYS = 28;
const CATALOGUE_READERS = ["immunizations:read", "immunizations:write", "vaccines:manage"];

/** `start` plus `count` steps; a month that lacks the day moves to its last day. */
export function after(start: string, step: AgeStep, count: number): string {
  if (step === "days") return addDays(start, count);
  if (step === "weeks") return addDays(start, count * 7);
  const [y, m, d] = start.split("-").map(Number);
  const months = step === "years" ? count * 12 : count;
  const total = m - 1 + months;
  const year = y + Math.floor(total / 12);
  const month = (total % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

const vaccineRef = (id: string) => {
  const v = byId(db.vaccines, id);
  return { id, name: v?.name ?? "Unknown vaccine" };
};

export function immunizationView(r: ImmunizationRow): Immunization {
  const { vaccine_id, ...rest } = r;
  return { ...rest, vaccine: vaccineRef(vaccine_id), entered_in_error: r.withdrawal !== null };
}

export function scheduleView(s: VaccinationScheduleRow): VaccinationSchedule {
  return {
    ...s,
    doses: s.doses.map(({ vaccine_id, ...d }) => ({ ...d, vaccine: vaccineRef(vaccine_id) })),
  };
}

function appliesTo(s: VaccinationScheduleRow, p: PatientRow, onDay: string) {
  if (s.sex && s.sex !== p.sex) return false;
  if (!s.until_age || !s.until_age_unit || !p.date_of_birth) return true;
  return onDay < after(p.date_of_birth, s.until_age_unit, s.until_age);
}

/** Records newest given first; `withdrawn` keeps the withdrawn ones. */
function recordsOf(patientId: string, withdrawn: boolean) {
  return db.immunizations
    .filter((r) => r.patient_id === patientId && (withdrawn || !r.withdrawal))
    .sort((a, b) => b.given_on.localeCompare(a.given_on) || b.recorded_at.localeCompare(a.recorded_at));
}

/** Each active schedule that applies to the patient, dose by dose, as of today. */
export function forecast(p: PatientRow): ScheduleForecast[] {
  const day = today();
  const given = new Map<string, ImmunizationRow>();
  for (const r of recordsOf(p.id, false).reverse()) {
    const key = `${r.vaccine_id}:${r.dose_number}`;
    if (!given.has(key)) given.set(key, r);
  }
  return db.vaccinationSchedules
    .filter((s) => s.is_active && appliesTo(s, p, day))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((s) => {
      const dates = new Map<string, string>();
      const charted = s.doses.filter((d) => byId(db.vaccines, d.vaccine_id)?.is_active || given.has(`${d.vaccine_id}:${d.dose_number}`));
      const worked = new Map<(typeof charted)[number], ForecastDose>();
      for (const d of [...charted].sort((a, b) => a.vaccine_id.localeCompare(b.vaccine_id) || a.dose_number - b.dose_number)) {
        const key = `${d.vaccine_id}:${d.dose_number}`;
        const rec = given.get(key);
        const vaccine = vaccineRef(d.vaccine_id);
        if (rec) {
          dates.set(key, rec.given_on);
          worked.set(d, { vaccine, dose_number: d.dose_number, due_on: null, status: "given", given: immunizationView(rec) });
          continue;
        }
        if (!p.date_of_birth) {
          worked.set(d, { vaccine, dose_number: d.dose_number, due_on: null, status: "no_birth_date", given: null });
          continue;
        }
        let due = after(p.date_of_birth, d.due_age_unit, d.due_age);
        const prevKey = `${d.vaccine_id}:${d.dose_number - 1}`;
        const previous = given.get(prevKey)?.given_on ?? dates.get(prevKey);
        if (d.min_days_after_previous && previous) {
          const earliest = addDays(previous, d.min_days_after_previous);
          if (earliest > due) due = earliest;
        }
        dates.set(key, due);
        const status = due > day ? "upcoming" : daysBetween(due, day) >= OVERDUE_DAYS ? "overdue" : "due";
        worked.set(d, { vaccine, dose_number: d.dose_number, due_on: due, status, given: null });
      }
      return { schedule: { id: s.id, name: s.name }, doses: charted.map((d) => worked.get(d)!) };
    });
}

function dueDoses(p: PatientRow): DueDose[] {
  return forecast(p)
    .flatMap((f) =>
      f.doses
        .filter((d) => (d.status === "due" || d.status === "overdue") && d.due_on)
        .map((d) => ({ schedule: f.schedule, vaccine: d.vaccine, dose_number: d.dose_number, due_on: d.due_on!, status: d.status })),
    )
    .sort((a, b) => a.due_on.localeCompare(b.due_on));
}

overviewParts.vaccinationsDue = dueDoses;
recordParts.immunizations = (p: PatientRow) => recordsOf(p.id, true).map(immunizationView);
mergeTables.immunizations = () => db.immunizations;

function readSchedule(ctx: Ctx, existing?: VaccinationScheduleRow) {
  const v = new Validator(ctx.body);
  const name = v.str("name", { required: true, min: 2, max: 100 });
  const description = v.str("description", { max: 500 });
  const sex = v.oneOf("sex", SEXES);
  const untilAge = v.int("until_age", { min: 1, max: 1200 });
  const untilUnit = v.oneOf("until_age_unit", STEPS);
  const isActive = existing ? v.bool("is_active", { notNull: true }) : undefined;
  const raw = v.list("doses", { required: true, min: 1, max: 60 }) ?? [];
  const doses = raw.map((item, i) => {
    const d = new Validator((item && typeof item === "object" ? item : {}) as Record<string, unknown>, ["body", "doses", i], v.errors);
    const out = {
      vaccine_id: d.uuid("vaccine_id", { required: true })!,
      dose_number: d.int("dose_number", { required: true, min: 1, max: 20 })!,
      due_age: d.int("due_age", { required: true, min: 0, max: 1200 })!,
      due_age_unit: d.oneOf("due_age_unit", STEPS, { required: true })!,
      min_days_after_previous: d.int("min_days_after_previous", { min: 1, max: 3650 }) ?? null,
    };
    return out;
  });
  if (!v.errors.length) {
    const seen = new Set(doses.map((d) => `${d.vaccine_id}:${d.dose_number}`));
    if (seen.size !== doses.length) v.rule("a vaccine's dose number appears twice");
    else if ((untilAge == null) !== (untilUnit == null)) v.rule("until_age and until_age_unit go together");
  }
  v.done();
  const taken = db.vaccinationSchedules.find((s) => s !== existing && s.name.toLowerCase() === name!.toLowerCase());
  if (taken) throw conflict("A vaccination schedule with this name already exists");
  const wanted = [...new Set(doses.map((d) => d.vaccine_id))];
  const unknown = wanted.filter((id) => !byId(db.vaccines, id)).sort();
  if (unknown.length) throw badRequest(`Unknown vaccine id(s): ${unknown.join(", ")}`);
  const used = new Set(existing?.doses.map((d) => d.vaccine_id) ?? []);
  if (wanted.some((id) => !byId(db.vaccines, id)!.is_active && !used.has(id))) {
    throw badRequest("A schedule can only use active vaccines");
  }
  return {
    name: name!,
    description: description ?? null,
    sex: sex ?? null,
    until_age: untilAge ?? null,
    until_age_unit: untilUnit ?? null,
    is_active: isActive ?? true,
    doses,
  };
}

export const immunizationHandlers = [
  /* ---------------------------------------------------------- vaccines */
  route(
    "get",
    "/vaccines",
    (ctx: Ctx) => {
      ctx.requireAny(...CATALOGUE_READERS);
      const q = querySearch(ctx.query);
      const rows = db.vaccines
        .filter((v) => (queryBool(ctx.query, "include_inactive") || v.is_active) && (!q || v.name.toLowerCase().includes(q.toLowerCase())))
        .sort((a, b) => a.name.localeCompare(b.name));
      return page(ctx, rows, (v) => ({ ...v }));
    },
    {},
  ),

  route(
    "post",
    "/vaccines",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const name = v.str("name", { required: true, min: 2, max: 100 });
      const description = v.str("description", { max: 500 });
      v.done();
      if (db.vaccines.some((x) => x.name.toLowerCase() === name!.toLowerCase())) throw conflict("A vaccine with this name already exists");
      const row = { id: uuid(), name: name!, description: description ?? null, is_active: true };
      db.vaccines.push(row);
      auditCtx(ctx, { action: "vaccine.created", resource_type: "vaccine", resource_id: row.id });
      return created({ ...row });
    },
    { perms: ["vaccines:manage"] },
  ),

  route(
    "patch",
    "/vaccines/:vaccineId",
    (ctx: Ctx) => {
      const row = mustFind(db.vaccines, ctx.params.vaccineId, "Vaccine not found");
      const v = new Validator(ctx.body);
      const name = v.str("name", { min: 2, max: 100, notNull: true });
      const description = v.str("description", { max: 500 });
      const active = v.bool("is_active", { notNull: true });
      v.done();
      if (name && db.vaccines.some((x) => x !== row && x.name.toLowerCase() === name.toLowerCase())) {
        throw conflict("A vaccine with this name already exists");
      }
      if (name !== undefined) row.name = name!;
      if (description !== undefined) row.description = description;
      if (active !== undefined) row.is_active = active!;
      auditCtx(ctx, { action: "vaccine.updated", resource_type: "vaccine", resource_id: row.id });
      return { ...row };
    },
    { perms: ["vaccines:manage"] },
  ),

  /* --------------------------------------------------------- schedules */
  route(
    "get",
    "/vaccination-schedules",
    (ctx: Ctx) => {
      ctx.requireAny(...CATALOGUE_READERS);
      return db.vaccinationSchedules
        .filter((s) => queryBool(ctx.query, "include_inactive") || s.is_active)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(scheduleView);
    },
    {},
  ),

  route(
    "get",
    "/vaccination-schedules/:scheduleId",
    (ctx: Ctx) => {
      ctx.requireAny(...CATALOGUE_READERS);
      return scheduleView(mustFind(db.vaccinationSchedules, ctx.params.scheduleId, "Vaccination schedule not found"));
    },
    {},
  ),

  route(
    "post",
    "/vaccination-schedules",
    (ctx: Ctx) => {
      const input = readSchedule(ctx);
      const row: VaccinationScheduleRow = { id: uuid(), ...input };
      db.vaccinationSchedules.push(row);
      auditCtx(ctx, { action: "vaccination_schedule.created", resource_type: "vaccination_schedule", resource_id: row.id, details: { doses: row.doses.length } });
      return created(scheduleView(row));
    },
    { perms: ["vaccines:manage"] },
  ),

  route(
    "put",
    "/vaccination-schedules/:scheduleId",
    (ctx: Ctx) => {
      const row = mustFind(db.vaccinationSchedules, ctx.params.scheduleId, "Vaccination schedule not found");
      Object.assign(row, readSchedule(ctx, row));
      auditCtx(ctx, { action: "vaccination_schedule.updated", resource_type: "vaccination_schedule", resource_id: row.id, details: { doses: row.doses.length, is_active: row.is_active } });
      return scheduleView(row);
    },
    { perms: ["vaccines:manage"] },
  ),

  /* ------------------------------------------------- a patient's doses */
  route(
    "get",
    "/patients/:patientId/immunizations",
    (ctx: Ctx): ImmunizationChart => {
      const p = getPatient(ctx.params.patientId);
      auditCtx(ctx, { action: "immunization.viewed", resource_type: "patient", resource_id: p.id, patient_id: p.id });
      return {
        records: recordsOf(p.id, queryBool(ctx.query, "include_entered_in_error")).map(immunizationView),
        schedules: forecast(p),
        birth_date_estimated: !!p.date_of_birth && p.dob_is_estimated,
      };
    },
    { perms: ["immunizations:read"] },
  ),

  route(
    "post",
    "/patients/:patientId/immunizations",
    (ctx: Ctx) => {
      const p = getPatient(ctx.params.patientId);
      const v = new Validator(ctx.body);
      const vaccineId = v.uuid("vaccine_id", { required: true });
      const doseNumber = v.int("dose_number", { required: true, min: 1, max: 20 });
      const givenOn = v.day("given_on");
      const givenHere = v.bool("given_here", { notNull: true }) ?? true;
      const batch = v.str("batch_number", { min: 1, max: 50 });
      const site = v.oneOf("site", SITES);
      const appointmentId = v.uuid("appointment_id");
      const notes = v.str("notes", { min: 1, max: 1000 });
      if (givenOn && givenOn > today()) v.push("value_error", ["given_on"], "Value error, can't be in the future", givenOn);
      if (!v.errors.length && givenHere && !batch) v.rule("batch_number is required for a dose given here");
      v.done();
      requireNotMerged(p);
      const vaccine = byId(db.vaccines, vaccineId!);
      if (!vaccine || (givenHere && !vaccine.is_active)) throw badRequest("The vaccine isn't on the list, or is no longer given here");
      if (appointmentId) {
        const a = byId(db.appointments, appointmentId);
        if (!a || a.patient_id !== p.id) throw badRequest("That appointment isn't one of this patient's");
      }
      const on = givenOn ?? today();
      if (p.date_of_birth && !p.dob_is_estimated && on < p.date_of_birth) {
        throw badRequest("A dose can't be given before the patient's birth date");
      }
      if (recordsOf(p.id, false).some((r) => r.vaccine_id === vaccine.id && r.dose_number === doseNumber)) {
        throw conflict(`Dose ${doseNumber} of ${vaccine.name} is already recorded for this patient`);
      }
      const row: ImmunizationRow = {
        id: uuid(),
        patient_id: p.id,
        vaccine_id: vaccine.id,
        dose_number: doseNumber!,
        given_on: on,
        given_here: givenHere,
        batch_number: batch ?? null,
        site: site ?? null,
        appointment_id: appointmentId ?? null,
        notes: notes ?? null,
        withdrawal: null,
        recorded_by: ctx.actor,
        recorded_at: nowIso(),
      };
      db.immunizations.push(row);
      auditCtx(ctx, {
        action: "immunization.recorded",
        resource_type: "immunization",
        resource_id: row.id,
        patient_id: p.id,
        details: { vaccine: vaccine.id, dose_number: row.dose_number, given_here: givenHere },
      });
      return created(immunizationView(row));
    },
    { perms: ["immunizations:write", "immunizations:read"] },
  ),

  route(
    "post",
    "/patients/:patientId/immunizations/:immunizationId/withdraw",
    (ctx: Ctx) => {
      const p = getPatient(ctx.params.patientId);
      const v = new Validator(ctx.body);
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      v.done();
      const r = byId(db.immunizations, ctx.params.immunizationId);
      if (!r || r.patient_id !== p.id) throw fail(404, "Vaccination not found");
      if (r.recorded_by.id !== ctx.user.id) throw forbidden("Only whoever recorded this vaccination can withdraw it");
      if (r.withdrawal) throw badRequest("This vaccination was already withdrawn");
      r.withdrawal = { reason: reason!, withdrawn_by: ctx.actor, withdrawn_at: nowIso() };
      auditCtx(ctx, { action: "immunization.withdrawn", resource_type: "immunization", resource_id: r.id, patient_id: p.id });
      return created(immunizationView(r));
    },
    { perms: ["immunizations:write", "immunizations:read"] },
  ),
];
