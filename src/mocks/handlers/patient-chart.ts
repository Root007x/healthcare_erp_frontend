/**
 * The chart's first screen and vital signs (guide 3.2), as the backend's
 * `patient_overview.py` and `vital_signs.py`. The overview leaves out, rather than
 * refuses, each section the reader may not see; every read is audited.
 */
import { config } from "@/config";
import type {
  Appointment,
  HistoryEntryDetail,
  OverviewSection,
  PatientMergeResult,
  PatientOverview,
  Prescription,
  SmsMessage,
  VitalMeasurements,
  VitalSigns,
} from "@/api/types";
import { byId, CURRENCY, invoiceFigures } from "../domain";
import { badRequest, conflict, fail, forbidden } from "../lib/errors";
import { pdfDocument, pdfResponse, type PdfLine } from "../lib/pdf";
import { created, page, route, type Ctx } from "../lib/http";
import { money } from "../lib/money";
import { uuid } from "../lib/random";
import { addDays, dayOf, nowIso, parseInstant, today } from "../lib/time";
import { queryBool, Validator } from "../lib/validate";
import { db, type PatientRow, type PrescriptionRow, type SmsRow, type VitalSignsRow } from "../store";
import {
  appointmentView,
  certificateView,
  consultationDetailView,
  historyDetailView,
  historyView,
  invoiceView,
  patientRef,
  patientView,
  prescriptionView,
  referralLetterView,
  referralView,
  vitalSignsView,
} from "../views";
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
  wardMedicines: (p: PatientRow) => NonNullable<PatientOverview["ward_medicines"]>;
  recentLabResults: (p: PatientRow, perms: Set<string>) => NonNullable<PatientOverview["recent_lab_results"]>;
  recentImagingReports: (p: PatientRow, perms: Set<string>) => NonNullable<PatientOverview["recent_imaging_reports"]>;
} = {
  recentLabResults: () => [],
  recentImagingReports: () => [],
  vaccinationsDue: () => [],
  consentsOnFile: () => [],
  death: () => null,
  wardMedicines: () => [],
};

/** Record-export sections later parts of the chart fill in, keyed by section. */
export const recordParts: Record<string, (p: PatientRow) => unknown[]> = {};

/** Rows that move with a merge, per backend table; later parts add theirs. */
export const mergeTables: Record<string, () => { patient_id: string }[]> = {
  appointments: () => db.appointments,
  medical_history_entries: () => db.history,
  invoices: () => db.invoices,
  credit_notes: () => db.creditNotes,
  dispensations: () => db.dispensations,
  referrals: () => db.referrals,
  medical_certificates: () => db.certificates,
  referral_letters: () => db.referralLetters,
  vital_signs: () => db.vitalSigns,
  sms_messages: () => db.sms,
  patient_policies: () => db.policies,
};

/** Extra merge refusals later parts add (two deaths, the same baby twice). */
export const mergeChecks: ((duplicate: PatientRow, survivor: PatientRow) => void)[] = [];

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

/** Who sees which section of an export (backend `patient_record.SECTION_PERMISSIONS`). */
const RECORD_SECTIONS: [string, string[]][] = [
  ["medical_history", ["medical_history:read"]],
  ["vital_signs", ["vitals:read"]],
  ["immunizations", ["immunizations:read"]],
  ["consents", ["consents:read"]],
  ["vital_records", ["vital_records:read"]],
  ["appointments", ["appointments:read"]],
  ["consultations", ["consultations:read"]],
  ["medical_documents", ["consultations:read"]],
  ["referrals", ["consultations:read"]],
  ["prescriptions", ["prescriptions:read"]],
  ["lab_results", ["lab:read", "lab:process", "lab:verify"]],
  ["imaging_reports", ["imaging:read", "imaging:perform", "imaging:report"]],
  ["admissions", ["admissions:read"]],
  ["billing", ["billing:read"]],
  ["attachments", ["attachments:read"]],
  ["inpatient_care", ["inpatient_care:read"]],
];

function readingLine(r: VitalSigns) {
  const bp = r.systolic_mmhg != null ? `BP ${r.systolic_mmhg}/${r.diastolic_mmhg}` : null;
  return [bp, r.pulse_bpm != null ? `P ${r.pulse_bpm}` : null, r.temperature_c != null ? `T ${r.temperature_c}` : null, r.spo2_percent != null ? `SpO2 ${r.spo2_percent}` : null, r.weight_kg != null ? `Wt ${r.weight_kg}` : null]
    .filter(Boolean)
    .join("  ");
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
        recent_lab_results: has("lab_results") ? overviewParts.recentLabResults(p, ctx.perms) : null,
        recent_imaging_reports: has("imaging_reports") ? overviewParts.recentImagingReports(p, ctx.perms) : null,
        running_prescriptions: has("prescriptions")
          ? db.prescriptions
              .filter((rx) => patientOfPrescription(rx) === p.id && isRunningOn(rx, day))
              .sort((a, b) => b.issued_at.localeCompare(a.issued_at))
              .map(prescriptionView)
          : null,
        vaccinations_due: has("immunizations") ? overviewParts.vaccinationsDue(p) : null,
        consents_on_file: has("consents") ? overviewParts.consentsOnFile(p) : null,
        death: has("vital_records") ? overviewParts.death(p) : null,
        ward_medicines: has("inpatient_care") ? overviewParts.wardMedicines(p) : null,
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
  route(
    "get",
    "/patients/:patientId/sms",
    (ctx: Ctx) => {
      const p = getPatient(ctx.params.patientId);
      const rows = db.sms
        .filter((m) => m.patient_id === p.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      return page(ctx, rows, ({ patient_id: _p, ...m }: SmsRow): SmsMessage => m);
    },
    { perms: ["patients:read"] },
  ),

  route(
    "post",
    "/patients/:patientId/merge",
    (ctx: Ctx): PatientMergeResult => {
      const duplicate = getPatient(ctx.params.patientId);
      const v = new Validator(ctx.body);
      const intoId = v.uuid("into_patient_id", { required: true });
      v.done();
      const survivor = getPatient(intoId!);
      if (duplicate.id === survivor.id) throw badRequest("A patient can't be merged into themselves");
      for (const x of [duplicate, survivor]) requireNotMerged(x);
      const upcoming = (pid: string) =>
        db.appointments.filter((a) => a.patient_id === pid && ["scheduled", "checked_in", "in_consultation"].includes(a.status));
      const mine = upcoming(duplicate.id);
      const theirs = upcoming(survivor.id);
      if (mine.some((a) => theirs.some((b) => a.start_at && b.start_at && a.end_at && b.end_at && a.start_at < b.end_at && b.start_at < a.end_at))) {
        throw conflict("The two patients have appointments at overlapping times; cancel one of them first");
      }
      const queued = (a: { status: string }) => a.status === "checked_in" || a.status === "in_consultation";
      if (mine.filter(queued).some((a) => theirs.filter(queued).some((b) => a.doctor_id === b.doctor_id && a.queue_date === b.queue_date))) {
        throw conflict("Both patients are in the same doctor's queue that day; cancel or complete one first");
      }
      for (const check of mergeChecks) check(duplicate, survivor);
      const moved: Record<string, number> = {};
      for (const [table, rows] of Object.entries(mergeTables)) {
        let n = 0;
        for (const r of rows()) {
          if (r.patient_id === duplicate.id) {
            r.patient_id = survivor.id;
            n += 1;
          }
        }
        if (n) moved[table] = n;
      }
      const now = nowIso();
      duplicate.merged_into = patientRef(survivor.id);
      duplicate.merged_at = now;
      duplicate.merged_by = ctx.actor;
      duplicate.updated_at = now;
      for (const pid of [survivor.id, duplicate.id]) {
        auditCtx(ctx, {
          action: "patient.merged",
          resource_type: "patient",
          resource_id: survivor.id,
          patient_id: pid,
          details: { duplicate: duplicate.id, survivor: survivor.id, moved, alert: true },
        });
      }
      return { patient: patientView(survivor), moved };
    },
    { perms: ["patients:merge", "patients:read"] },
  ),

  route(
    "get",
    "/patients/:patientId/record",
    (ctx: Ctx) => {
      const p = getPatient(ctx.params.patientId);
      const format = ctx.query.get("format") ?? "pdf";
      if (format !== "pdf" && format !== "json") throw fail(422, "format must be pdf or json");
      const included = RECORD_SECTIONS.filter(([, perms]) => perms.some((x) => ctx.can(x))).map(([s]) => s);
      const has = (s: string) => included.includes(s);
      const visits = db.appointments.filter((a) => a.patient_id === p.id);
      const visitIds = new Set(visits.map((a) => a.id));
      const sections: Record<string, unknown[] | null> = {
        medical_history: has("medical_history") ? db.history.filter((e) => e.patient_id === p.id).map(historyDetailView) : null,
        vital_signs: has("vital_signs") ? readingsOf(p.id, true).map(vitalSignsView) : null,
        appointments: has("appointments") ? visits.sort((a, b) => a.queue_date.localeCompare(b.queue_date)).map(appointmentView) : null,
        consultations: has("consultations")
          ? db.consultations.filter((c) => visitIds.has(c.appointment_id)).map(consultationDetailView)
          : null,
        certificates: has("medical_documents") ? db.certificates.filter((c) => c.patient_id === p.id).map(certificateView) : null,
        referral_letters: has("medical_documents") ? db.referralLetters.filter((c) => c.patient_id === p.id).map(referralLetterView) : null,
        referrals: has("referrals") ? db.referrals.filter((r) => r.patient_id === p.id).map(referralView) : null,
        prescriptions: has("prescriptions")
          ? db.prescriptions.filter((rx) => patientOfPrescription(rx) === p.id).map(prescriptionView)
          : null,
        invoices: has("billing") ? db.invoices.filter((i) => i.patient_id === p.id).map(invoiceView) : null,
        lab_orders: has("lab_results") ? (recordParts.lab_orders?.(p) ?? []) : null,
        imaging_orders: has("imaging_reports") ? (recordParts.imaging_orders?.(p) ?? []) : null,
        admissions: has("admissions") ? (recordParts.admissions?.(p) ?? []) : null,
        inpatient_care: has("inpatient_care") ? (recordParts.inpatient_care?.(p) ?? []) : null,
        immunizations: has("immunizations") ? (recordParts.immunizations?.(p) ?? []) : null,
        consents: has("consents") ? (recordParts.consents?.(p) ?? []) : null,
        births: has("vital_records") ? (recordParts.births?.(p) ?? []) : null,
        deaths: has("vital_records") ? (recordParts.deaths?.(p) ?? []) : null,
        attachments: has("attachments") ? (recordParts.attachments?.(p) ?? []) : null,
      };
      auditCtx(ctx, {
        action: "patient.record_exported",
        resource_type: "patient",
        resource_id: p.id,
        patient_id: p.id,
        details: { format, sections: included },
      });
      const exportedAt = nowIso();
      if (format === "json") {
        return { patient: patientView(p), exported_at: exportedAt, included, ...sections };
      }
      const lines: PdfLine[] = [
        { text: config.hospitalName, size: 16, bold: true },
        { text: `Patient record: ${p.full_name} (${p.patient_number})`, size: 12, gap: 6 },
        { text: `Exported ${exportedAt.slice(0, 16).replace("T", " ")} by ${ctx.actor.full_name ?? "staff"}`, size: 9, rule: true },
        { text: "Holds only the sections the reader may see. Files are listed, not included.", size: 8, gap: 6 },
      ];
      for (const [name, rows] of Object.entries(sections)) {
        if (rows === null) continue;
        lines.push({ text: name.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()), bold: true, right: `${rows.length}`, gap: 10, rule: true });
        if (name === "vital_signs") {
          for (const r of (rows as VitalSigns[]).slice(0, 100)) {
            lines.push({ text: `${r.measured_at.slice(0, 16).replace("T", " ")}  ${readingLine(r)}${r.entered_in_error ? "  (withdrawn)" : ""}`, size: 8 });
          }
        } else if (name === "medical_history") {
          for (const e of rows as HistoryEntryDetail[]) lines.push({ text: `${e.category.replace(/_/g, " ")}: ${e.current.title} (${e.current.status})`, size: 8 });
        } else if (name === "appointments") {
          for (const a of rows as Appointment[]) lines.push({ text: `${a.queue_date}  ${a.doctor.full_name}  ${a.status.replace(/_/g, " ")}`, size: 8 });
        } else if (name === "prescriptions") {
          for (const rx of rows as Prescription[]) {
            lines.push({ text: `${rx.issued_at.slice(0, 10)}  ${rx.items.map((i) => `${i.medicine.name} ${i.dose} ${i.frequency}`).join("; ").slice(0, 110)}`, size: 8 });
          }
        }
      }
      return pdfResponse(pdfDocument(`Record ${p.patient_number}`, lines), `record_${p.patient_number}.pdf`);
    },
    { perms: ["patients:export", "patients:read"] },
  ),
];
