/**
 * Discharge summaries (guide 3.15), as the backend's `discharge_summary.py`: one per
 * stay, versioned and append-only. Any doctor drafts, amends and signs; only a signed
 * version prints, and changing a signed one needs a reason and a new signature.
 */
import { config } from "@/config";
import type { DischargeSummary, DischargeSummaryVersion } from "@/api/types";
import { dischargeOutcomeLabel } from "@/lib/labels";
import { badRequest, notFound } from "../lib/errors";
import { route, type Ctx } from "../lib/http";
import { pdfDocument, pdfResponse, type PdfLine } from "../lib/pdf";
import { uuid } from "../lib/random";
import { dayOf, nowIso } from "../lib/time";
import { Validator } from "../lib/validate";
import { db, type AdmissionRow } from "../store";
import { medicationOrderView, staffSummary } from "../views";
import { admissionView, getAdmission } from "./admissions";
import { auditCtx, requireBasedOn } from "./guards";
import { recordParts } from "./patient-chart";
import { CARE, fluidChart, noteView, requireAnyDoctor } from "./ward-care";

function getSummary(a: AdmissionRow) {
  if (!a.summary) throw notFound("No discharge summary yet");
  return a.summary;
}

const view = (a: AdmissionRow, s: NonNullable<AdmissionRow["summary"]>): DischargeSummary => ({ id: s.id, admission_id: a.id, versions: s.versions });

export const dischargeSummaryHandlers = [
  route(
    "get",
    "/admissions/:admissionId/discharge-summary",
    (ctx: Ctx) => {
      const a = getAdmission(ctx);
      const s = getSummary(a);
      auditCtx(ctx, { action: "discharge_summary.viewed", resource_type: "discharge_summary", resource_id: s.id, patient_id: a.patient_id });
      return view(a, s);
    },
    CARE,
  ),

  route(
    "put",
    "/admissions/:admissionId/discharge-summary",
    (ctx: Ctx) => {
      const a = getAdmission(ctx);
      const v = new Validator(ctx.body);
      const long = { min: 2, max: 10_000 };
      const based = v.int("based_on_version", { min: 0 }) ?? 0;
      const content = {
        diagnosis: v.str("diagnosis", { required: true, ...long })!,
        hospital_course: v.str("hospital_course", { required: true, ...long })!,
        procedures: v.str("procedures", long) ?? null,
        condition_at_discharge: v.str("condition_at_discharge", { min: 1, max: 500 }) ?? null,
        home_medicines: v.str("home_medicines", long) ?? null,
        advice: v.str("advice", long) ?? null,
        follow_up_date: v.day("follow_up_date") ?? null,
      };
      const reason = v.str("change_reason", { min: 3, max: 500 });
      v.done();
      ctx.require("consultations:write");
      requireAnyDoctor(ctx);
      if (a.status === "cancelled") throw badRequest("This admission was cancelled");
      const current = a.summary?.versions.at(-1);
      let signed = false;
      if (!current) {
        if (based !== 0) throw badRequest("There is no summary to change yet: send based_on_version 0");
        a.summary = { id: uuid(), versions: [] };
      } else {
        requireBasedOn(current.version, based, "discharge summary");
        signed = a.summary!.versions.some((x) => x.signature);
        if (signed && !reason) throw badRequest("Amending a signed discharge summary needs a change_reason");
      }
      const s = a.summary!;
      const next: DischargeSummaryVersion = {
        version: (current?.version ?? 0) + 1,
        ...content,
        change_reason: signed ? reason! : null,
        recorded_by: ctx.actor,
        recorded_at: nowIso(),
        signature: null,
      };
      s.versions.push(next);
      auditCtx(ctx, { action: "discharge_summary.saved", resource_type: "discharge_summary", resource_id: s.id, patient_id: a.patient_id, details: { admission: a.id, version: next.version } });
      return view(a, s);
    },
    CARE,
  ),

  route(
    "post",
    "/admissions/:admissionId/discharge-summary/sign",
    (ctx: Ctx) => {
      const a = getAdmission(ctx);
      const v = new Validator(ctx.body);
      const version = v.int("version", { required: true, min: 1 });
      v.done();
      ctx.require("consultations:write");
      const doctorId = requireAnyDoctor(ctx);
      const s = getSummary(a);
      const current = s.versions.at(-1)!;
      requireBasedOn(current.version, version!, "discharge summary");
      if (current.signature) throw badRequest("This version is already signed");
      current.signature = { doctor: staffSummary(doctorId)!, signed_by: ctx.actor, signed_at: nowIso() };
      auditCtx(ctx, { action: "discharge_summary.signed", resource_type: "discharge_summary", resource_id: s.id, patient_id: a.patient_id, details: { version: current.version } });
      return view(a, s);
    },
    CARE,
  ),

  route(
    "get",
    "/admissions/:admissionId/discharge-summary/pdf",
    (ctx: Ctx) => {
      const row = getAdmission(ctx);
      const s = getSummary(row);
      const v = s.versions.filter((x) => x.signature).at(-1);
      if (!v) throw badRequest("This discharge summary isn't signed yet: nothing final to print");
      auditCtx(ctx, { action: "discharge_summary.viewed", resource_type: "discharge_summary", resource_id: s.id, patient_id: row.patient_id });
      const a = admissionView(row);
      const part = (label: string, text: string | null): PdfLine[] =>
        text ? [{ text: label, bold: true, gap: 8 }, ...text.split("\n").map((t) => ({ text: t }))] : [];
      const lines: PdfLine[] = [
        { text: config.hospitalName, size: 16, bold: true, rule: true },
        { text: "Discharge summary", size: 13, bold: true, gap: 10 },
        { text: `${a.patient.full_name} (${a.patient.patient_number})`, gap: 6 },
        {
          text: `${a.number}, admitted ${dayOf(a.admitted_at)}, ${a.discharged_at ? `discharged ${dayOf(a.discharged_at)}${a.outcome ? ` (${dischargeOutcomeLabel[a.outcome]})` : ""}` : "still admitted"}, under ${a.doctor.full_name}`,
          rule: true,
        },
        ...part("Diagnosis", v.diagnosis),
        ...part("Hospital course", v.hospital_course),
        ...part("Procedures", v.procedures),
        ...part("Condition at discharge", v.condition_at_discharge),
        ...part("Medicines to take home", v.home_medicines),
        ...part("Advice", v.advice),
        ...part("Follow-up", v.follow_up_date),
        { text: `${v.change_reason ? `Amended (version ${v.version}). ` : ""}Signed ${dayOf(v.signature!.signed_at)} by ${v.signature!.doctor.full_name}`, gap: 14 },
      ];
      return pdfResponse(pdfDocument(`Discharge summary ${a.number}`, lines), `${a.number}-discharge-summary.pdf`);
    },
    CARE,
  ),
];

/** The export's ward record of each stay: signed summaries only, as it leaves the hospital. */
recordParts.inpatient_care = (p) =>
  db.admissions
    .filter((a) => a.patient_id === p.id)
    .map((a) => ({
      admission_id: a.id,
      admission_number: a.number,
      notes: a.notes.map((n) => noteView(a, n)),
      fluids: fluidChart(a, true).entries,
      medication_orders: a.orders.map((o) => medicationOrderView(a, o)),
      discharge_summary: a.summary?.versions.filter((v) => v.signature) ?? [],
    }));
