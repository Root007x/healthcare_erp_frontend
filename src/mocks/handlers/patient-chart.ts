/**
 * The chart's first screen and vital signs (guide 3.2), as the backend's
 * `patient_overview.py` and `vital_signs.py`. The overview leaves out, rather than
 * refuses, each section the reader may not see; every read is audited.
 */
import type { OverviewSection, PatientOverview, VitalMeasurements } from "@/api/types";
import { byId, CURRENCY, invoiceFigures } from "../domain";
import { badRequest, fail, forbidden } from "../lib/errors";
import { created, page, route, type Ctx } from "../lib/http";
import { money } from "../lib/money";
import { uuid } from "../lib/random";
import { addDays, dayOf, nowIso, parseInstant, today } from "../lib/time";
import { queryBool, Validator } from "../lib/validate";
import { db, type PatientRow, type PrescriptionRow, type VitalSignsRow } from "../store";
import { historyView, patientView, prescriptionView, vitalSignsView } from "../views";
import { auditCtx } from "./guards";
import { getPatient } from "./patients";
import { patientOfPrescription } from "./prescriptions";

/** Holding any one of these shows the section (backend `SECTION_PERMISSIONS`). */
const SECTION_PERMISSIONS: [OverviewSection, string[]][] = [
  ["medical_history", ["medical_history:read"]],
  ["vital_signs", ["vitals:read"]],
  ["lab_results", ["lab:read", "lab:process", "lab:verify"]],
  ["imaging_reports", ["imaging:read", "imaging:perform", "imaging:report"]],
  ["prescriptions", ["prescriptions:read"]],
  ["balance", ["billing:read"]],
  ["immunizations", ["immunizations:read"]],
  ["consents", ["consents:read"]],
  ["vital_records", ["vital_records:read"]],
  ["inpatient_care", ["inpatient_care:read"]],
];

/** Pieces later parts of the chart fill in (vaccinations, consents, deaths). */
export const overviewParts: {
  vaccinationsDue: (p: PatientRow) => PatientOverview["vaccinations_due"];
  consentsOnFile: (p: PatientRow) => PatientOverview["consents_on_file"];
  death: (p: PatientRow) => PatientOverview["death"];
} = {
  vaccinationsDue: () => [],
  consentsOnFile: () => [],
  death: () => null,
};

/** The backend's `require_not_merged`: a merged duplicate takes no new records. */
export function requireNotMerged(p: PatientRow) {
  if (p.merged_into) throw badRequest(`This patient was merged into ${p.merged_into.patient_number}`);
}

/** A course of N days runs from the day it was issued through day N; no duration runs on. */
export function isRunningOn(rx: PrescriptionRow, day: string): boolean {
  if (rx.cancellation) return false;
  const issued = dayOf(rx.issued_at);
  return rx.items.some((i) => i.duration_days == null || addDays(issued, i.duration_days) > day);
}

const MEASUREMENTS: (keyof VitalMeasurements)[] = [
  "systolic_mmhg",
  "diastolic_mmhg",
  "pulse_bpm",
  "respiratory_rate",
  "temperature_c",
  "spo2_percent",
  "weight_kg",
  "height_cm",
  "blood_glucose_mmol_l",
  "pain_score",
];

/** Readings not withdrawn (unless asked), newest measurement first. */
function readingsOf(patientId: string, withdrawn = false, appointmentId?: string | null): VitalSignsRow[] {
  return db.vitalSigns
    .filter((r) => r.patient_id === patientId && (withdrawn || !r.withdrawal))
    .filter((r) => !appointmentId || r.appointment_id === appointmentId)
    .sort((a, b) => b.measured_at.localeCompare(a.measured_at) || b.recorded_at.localeCompare(a.recorded_at));
}

export const patientChartHandlers = [
  route(
    "get",
    "/patients/:patientId/overview",
    (ctx: Ctx): PatientOverview => {
      const p = getPatient(ctx.params.patientId);
      const included = SECTION_PERMISSIONS.filter(([, perms]) => perms.some((x) => ctx.can(x))).map(([s]) => s);
      const has = (s: OverviewSection) => included.includes(s);
      const active = db.history.filter((e) => e.patient_id === p.id && e.versions.at(-1)!.status === "active");
      const of = (c: string) =>
        active
          .filter((e) => e.category === c)
          .sort((a, b) => a.created_at.localeCompare(b.created_at))
          .map(historyView);
      const day = today();
      const owed = db.invoices
        .filter((i) => i.patient_id === p.id && !i.void)
        .reduce((s, i) => s + Math.max(0, invoiceFigures(i).balance), 0);
      const latest = readingsOf(p.id)[0];
      auditCtx(ctx, {
        action: "patient.overview_viewed",
        resource_type: "patient",
        resource_id: p.id,
        patient_id: p.id,
        details: { sections: included },
      });
      return {
        patient: patientView(p),
        included,
        allergies: has("medical_history") ? of("allergy") : null,
        chronic_conditions: has("medical_history") ? of("chronic_condition") : null,
        current_medications: has("medical_history") ? of("current_medication") : null,
        latest_vital_signs: has("vital_signs") && latest ? vitalSignsView(latest) : null,
        // The mock has no lab, imaging or ward data yet.
        recent_lab_results: has("lab_results") ? [] : null,
        recent_imaging_reports: has("imaging_reports") ? [] : null,
        running_prescriptions: has("prescriptions")
          ? db.prescriptions
              .filter((rx) => patientOfPrescription(rx) === p.id && isRunningOn(rx, day))
              .sort((a, b) => b.issued_at.localeCompare(a.issued_at))
              .map(prescriptionView)
          : null,
        vaccinations_due: has("immunizations") ? overviewParts.vaccinationsDue(p) : null,
        consents_on_file: has("consents") ? overviewParts.consentsOnFile(p) : null,
        death: has("vital_records") ? overviewParts.death(p) : null,
        ward_medicines: has("inpatient_care") ? [] : null,
        outstanding: has("balance") ? money(owed) : null,
        currency: CURRENCY,
      };
    },
    { perms: ["patients:read"] },
  ),

  route(
    "get",
    "/patients/:patientId/vitals",
    (ctx: Ctx) => {
      const p = getPatient(ctx.params.patientId);
      const rows = readingsOf(p.id, queryBool(ctx.query, "include_entered_in_error"), ctx.query.get("appointment_id"));
      auditCtx(ctx, { action: "vitals.viewed", resource_type: "patient", resource_id: p.id, patient_id: p.id });
      return page(ctx, rows, vitalSignsView);
    },
    { perms: ["vitals:read"] },
  ),

  route(
    "post",
    "/patients/:patientId/vitals",
    (ctx: Ctx) => {
      const p = getPatient(ctx.params.patientId);
      const v = new Validator(ctx.body);
      const m: VitalMeasurements = {
        systolic_mmhg: v.int("systolic_mmhg", { min: 40, max: 300 }),
        diastolic_mmhg: v.int("diastolic_mmhg", { min: 20, max: 200 }),
        pulse_bpm: v.int("pulse_bpm", { min: 20, max: 300 }),
        respiratory_rate: v.int("respiratory_rate", { min: 4, max: 80 }),
        temperature_c: v.decimal("temperature_c", { min: 25, max: 45, places: 1 }),
        spo2_percent: v.int("spo2_percent", { min: 50, max: 100 }),
        weight_kg: v.decimal("weight_kg", { min: 0.3, max: 500, places: 2 }),
        height_cm: v.decimal("height_cm", { min: 20, max: 272, places: 1 }),
        blood_glucose_mmol_l: v.decimal("blood_glucose_mmol_l", { min: 0.5, max: 60, places: 1 }),
        pain_score: v.int("pain_score", { min: 0, max: 10 }),
      };
      const measuredAt = v.instant("measured_at");
      const appointmentId = v.uuid("appointment_id");
      if (measuredAt && parseInstant(measuredAt)! > Date.now() + 5 * 60_000) {
        v.push("value_error", ["measured_at"], "Value error, can't be in the future", measuredAt);
      }
      if (!v.errors.length) {
        if (MEASUREMENTS.every((k) => m[k] == null)) v.rule("send at least one measurement");
        else if ((m.systolic_mmhg == null) !== (m.diastolic_mmhg == null)) {
          v.rule("blood pressure needs both systolic_mmhg and diastolic_mmhg");
        } else if (m.systolic_mmhg != null && m.systolic_mmhg <= m.diastolic_mmhg!) {
          v.rule("systolic_mmhg must be higher than diastolic_mmhg");
        }
      }
      v.done();
      requireNotMerged(p);
      if (appointmentId) {
        const a = byId(db.appointments, appointmentId);
        if (!a || a.patient_id !== p.id) throw badRequest("That appointment isn't one of this patient's");
      }
      const now = nowIso();
      const row: VitalSignsRow = {
        id: uuid(),
        patient_id: p.id,
        appointment_id: appointmentId ?? null,
        measured_at: measuredAt ?? now,
        ...Object.fromEntries(MEASUREMENTS.map((k) => [k, m[k] ?? null])),
        withdrawal: null,
        recorded_by: ctx.actor,
        recorded_at: now,
      };
      db.vitalSigns.push(row);
      auditCtx(ctx, {
        action: "vitals.recorded",
        resource_type: "vital_signs",
        resource_id: row.id,
        patient_id: p.id,
        details: { appointment: row.appointment_id, fields: MEASUREMENTS.filter((k) => m[k] != null) },
      });
      return created(vitalSignsView(row));
    },
    { perms: ["vitals:write"] },
  ),

  route(
    "post",
    "/patients/:patientId/vitals/:vitalsId/withdraw",
    (ctx: Ctx) => {
      const p = getPatient(ctx.params.patientId);
      const v = new Validator(ctx.body);
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      v.done();
      const r = byId(db.vitalSigns, ctx.params.vitalsId);
      if (!r || r.patient_id !== p.id) throw fail(404, "Vital signs not found");
      if (r.recorded_by.id !== ctx.user.id) throw forbidden("Only whoever recorded these vital signs can withdraw them");
      if (r.withdrawal) throw badRequest("These vital signs were already withdrawn");
      r.withdrawal = { reason: reason!, withdrawn_by: ctx.actor, withdrawn_at: nowIso() };
      auditCtx(ctx, { action: "vitals.withdrawn", resource_type: "vital_signs", resource_id: r.id, patient_id: p.id });
      return created(vitalSignsView(r));
    },
    { perms: ["vitals:write"] },
  ),
];
