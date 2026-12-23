/** Prescriptions: issued on a consultation, cancelled but never edited (guide 3.8). */
import type { Route as DrugRoute } from "@/api/types";
import { byId, mustFind, safetyWarnings } from "../domain";
import { badRequest, conflict, forbidden } from "../lib/errors";
import { created, route, type Ctx } from "../lib/http";
import { uuid } from "../lib/random";
import { nowIso } from "../lib/time";
import { queryBool, Validator } from "../lib/validate";
import { db, type PrescriptionItemRow, type PrescriptionRow } from "../store";
import { prescriptionView } from "../views";
import { getConsultation, requireAuthor } from "./clinical";
import { auditCtx, requireTheDoctor } from "./guards";
import { getPatient } from "./patients";

export const ROUTES: readonly DrugRoute[] = [
  "oral", "sublingual", "intravenous", "intramuscular", "subcutaneous", "topical", "inhaled", "nasal", "ophthalmic", "otic", "rectal", "other",
];

/** The items of a prescription or template (backend `PrescriptionItemInput`), checked in `v`. */
export function readPrescriptionItems(v: Validator, list: unknown[]): PrescriptionItemRow[] {
  const items: PrescriptionItemRow[] = [];
  list.forEach((raw, i) => {
    const iv = new Validator((raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>, ["body", "items", i], v.errors);
    const medicineId = iv.uuid("medicine_id", { required: true });
    const dose = iv.str("dose", { required: true, min: 1, max: 50 });
    const drugRoute = iv.oneOf("route", ROUTES, { required: true });
    const frequency = iv.str("frequency", { required: true, min: 1, max: 50 });
    const days = iv.int("duration_days", { min: 1, max: 365 });
    const quantity = iv.int("quantity", { required: true, min: 1, max: 10_000 });
    const instructions = iv.str("instructions", { max: 300 });
    if (medicineId && dose && drugRoute && frequency && quantity) {
      items.push({
        id: uuid(),
        medicine_id: medicineId,
        dose,
        route: drugRoute,
        frequency,
        duration_days: days ?? null,
        quantity,
        instructions: instructions ?? null,
      });
    }
  });
  return items;
}

export const getPrescription = (id: string) => mustFind(db.prescriptions, id, "Prescription not found");

export function patientOfPrescription(rx: PrescriptionRow) {
  const c = byId(db.consultations, rx.consultation_id)!;
  return byId(db.appointments, c.appointment_id)!.patient_id;
}

export const prescriptionHandlers = [
  route(
    "get",
    "/consultations/:consultationId/prescriptions",
    (ctx: Ctx) => {
      const c = getConsultation(ctx.params.consultationId);
      const a = byId(db.appointments, c.appointment_id)!;
      auditCtx(ctx, { action: "prescription.viewed", resource_type: "consultation", resource_id: c.id, patient_id: a.patient_id });
      return db.prescriptions
        .filter((rx) => rx.consultation_id === c.id)
        .sort((x, y) => x.issued_at.localeCompare(y.issued_at))
        .map(prescriptionView);
    },
    { perms: ["prescriptions:read"] },
  ),

  route(
    "post",
    "/consultations/:consultationId/prescriptions",
    (ctx: Ctx) => {
      const c = getConsultation(ctx.params.consultationId);
      requireAuthor(ctx, c, "prescribe on this consultation");
      const v = new Validator(ctx.body);
      const list = v.list("items", { required: true, min: 1, max: 30 }) ?? [];
      const notes = v.str("notes", { max: 1000 });
      const overrideReason = v.str("override_reason", { min: 3, max: 500 });
      const items = readPrescriptionItems(v, list);
      v.done();
      for (const item of items) {
        const m = byId(db.medicines, item.medicine_id);
        if (!m) throw badRequest(`Unknown medicine: ${item.medicine_id}`);
        if (!m.is_active) throw badRequest(`${m.name} ${m.strength ?? ""} is deactivated`.replace(/ +/g, " ").trim());
      }
      // Guide 3.8: allergies and the same drug twice refuse it, unless overridden with a reason.
      const patientId = byId(db.appointments, c.appointment_id)!.patient_id;
      const warnings = safetyWarnings(patientId, items.map((i) => i.medicine_id));
      if (warnings.length && !overrideReason) {
        auditCtx(ctx, { action: "prescription.safety_warned", resource_type: "consultation", resource_id: c.id, patient_id: patientId, details: { warnings: [...new Set(warnings.map((w) => w.kind))].sort() } });
        throw conflict(
          "Check these safety warnings before prescribing. To prescribe anyway, send the request again with an override_reason.",
          { warnings },
        );
      }
      const rx: PrescriptionRow = {
        id: uuid(),
        consultation_id: c.id,
        status: "active",
        items,
        notes: notes ?? null,
        issued_by: ctx.actor,
        issued_at: nowIso(),
        cancellation: null,
        override_reason: warnings.length ? overrideReason! : null,
        overridden_warnings: warnings.length ? warnings : null,
      };
      db.prescriptions.push(rx);
      auditCtx(ctx, { action: "prescription.issued", resource_type: "prescription", resource_id: rx.id, patient_id: patientOfPrescription(rx), details: { items: items.length } });
      return created(prescriptionView(rx));
    },
    { perms: ["prescriptions:write"] },
  ),

  route(
    "get",
    "/prescriptions/:prescriptionId",
    (ctx: Ctx) => {
      const rx = getPrescription(ctx.params.prescriptionId);
      auditCtx(ctx, { action: "prescription.viewed", resource_type: "prescription", resource_id: rx.id, patient_id: patientOfPrescription(rx) });
      return prescriptionView(rx);
    },
    { perms: ["prescriptions:read"] },
  ),

  route(
    "post",
    "/prescriptions/:prescriptionId/cancel",
    (ctx: Ctx) => {
      const rx = getPrescription(ctx.params.prescriptionId);
      const c = byId(db.consultations, rx.consultation_id)!;
      const a = byId(db.appointments, c.appointment_id)!;
      requireTheDoctor(ctx, a.doctor_id, "cancel its prescriptions");
      if (rx.issued_by.id !== ctx.user.id) throw forbidden("Only the account that issued this prescription can cancel it");
      const v = new Validator(ctx.body);
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      v.done();
      if (rx.status === "cancelled") throw badRequest("This prescription is already cancelled");
      rx.status = "cancelled";
      rx.cancellation = { reason: reason!, cancelled_by: ctx.actor, cancelled_at: nowIso() };
      auditCtx(ctx, { action: "prescription.cancelled", resource_type: "prescription", resource_id: rx.id, patient_id: a.patient_id });
      return prescriptionView(rx);
    },
    { perms: ["prescriptions:write"] },
  ),

  route(
    "get",
    "/patients/:patientId/prescriptions",
    (ctx: Ctx) => {
      const p = getPatient(ctx.params.patientId);
      const all = queryBool(ctx.query, "include_cancelled");
      auditCtx(ctx, { action: "prescription.viewed", resource_type: "patient", resource_id: p.id, patient_id: p.id });
      return db.prescriptions
        .filter((rx) => patientOfPrescription(rx) === p.id && (all || rx.status === "active"))
        .sort((x, y) => y.issued_at.localeCompare(x.issued_at))
        .map(prescriptionView);
    },
    { perms: ["prescriptions:read"] },
  ),
];
