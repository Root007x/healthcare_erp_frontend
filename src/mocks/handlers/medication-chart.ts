/**
 * The medicine chart of a stay (guide 3.15), as the backend's `medication_chart.py`:
 * doctors order and stop ward medicines, nurses chart the doses, and the pharmacy
 * supplies the ward against the running orders. Charting never touches stock.
 */
import type { Route, SafetyWarning, WardDoseStatus, WardOrder } from "@/api/types";
import { byId, openAdmissionOf, safetyWarnings, suppliedFor, supplyWard } from "../domain";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { created, page, route, type Ctx } from "../lib/http";
import { uuid } from "../lib/random";
import { nowIso, parseInstant } from "../lib/time";
import { Validator } from "../lib/validate";
import { db, type AdmissionRow, type MedicationOrderRow, type MedicineRow } from "../store";
import { dispensationView, medicationOrderView, medicineRef, patientRef } from "../views";
import { getAdmission, requireAdmitted } from "./admissions";
import { auditCtx } from "./guards";
import { overviewParts } from "./patient-chart";
import { ROUTES } from "./prescriptions";
import { CARE, pastInstant, requireAnyDoctor } from "./ward-care";

const DOSES: readonly WardDoseStatus[] = ["given", "held", "refused"];
const STOP_WHO = "Only the doctor who ordered it, or the stay's doctor, can stop a medicine order";
const ORDER_WARNINGS =
  "Check these safety warnings before ordering. To order anyway, send the request again with an override_reason.";

function getOrder(a: AdmissionRow, ctx: Ctx): MedicationOrderRow {
  const o = a.orders.find((x) => x.id === ctx.params.orderId);
  if (!o) throw notFound("Medicine order not found");
  return o;
}

/** The patient's allergies, and the same drug already running on this stay. */
function orderWarnings(a: AdmissionRow, m: MedicineRow): SafetyWarning[] {
  const warnings = safetyWarnings(a.patient_id, [m.id]);
  const generic = (m.generic_name ?? "").trim().toLowerCase();
  for (const o of a.orders) {
    if (o.stop) continue;
    const other = byId(db.medicines, o.medicine_id)!;
    if (other.id !== m.id && !(generic && (other.generic_name ?? "").trim().toLowerCase() === generic)) continue;
    warnings.push({
      kind: "duplicate_drug",
      message: `${other.name} (${other.generic_name || other.name}) is already ordered for this stay (${o.dose}, ${o.frequency})`,
      medicine_ids: [...new Set([m.id, other.id])],
    });
  }
  return warnings;
}

export const medicationChartHandlers = [
  route(
    "get",
    "/admissions/:admissionId/medications",
    (ctx: Ctx) => {
      const a = getAdmission(ctx);
      auditCtx(ctx, { action: "medication_chart.viewed", resource_type: "admission", resource_id: a.id, patient_id: a.patient_id });
      return { orders: [...a.orders].sort((x, y) => x.ordered_at.localeCompare(y.ordered_at)).map((o) => medicationOrderView(a, o)) };
    },
    CARE,
  ),

  route(
    "post",
    "/admissions/:admissionId/medications",
    (ctx: Ctx) => {
      const a = getAdmission(ctx);
      const v = new Validator(ctx.body);
      const medicineId = v.uuid("medicine_id", { required: true });
      const dose = v.str("dose", { required: true, min: 1, max: 50 });
      const drugRoute = v.oneOf("route", ROUTES, { required: true });
      const frequency = v.str("frequency", { required: true, min: 1, max: 50 });
      const asNeeded = v.bool("as_needed");
      const instructions = v.str("instructions", { max: 300 });
      const override = v.str("override_reason", { min: 3, max: 500 });
      v.done();
      ctx.require("prescriptions:write");
      const doctorId = requireAnyDoctor(ctx, "Only a doctor (an active doctor's linked account) can order medicines");
      const m = byId(db.medicines, medicineId!);
      if (!m) throw notFound("Unknown medicine");
      if (!m.is_active) throw badRequest(`This medicine is no longer prescribable: ${m.name}`);
      requireAdmitted(a);
      const warnings = orderWarnings(a, m);
      const kinds = [...new Set(warnings.map((w) => w.kind))].sort();
      if (warnings.length && !override) {
        auditCtx(ctx, { action: "medication_order.safety_warned", resource_type: "admission", resource_id: a.id, patient_id: a.patient_id, details: { warnings: kinds } });
        throw conflict(ORDER_WARNINGS, { warnings });
      }
      const o: MedicationOrderRow = {
        id: uuid(),
        medicine_id: m.id,
        dose: dose!,
        route: drugRoute as Route,
        frequency: frequency!,
        as_needed: asNeeded ?? false,
        instructions: instructions || null,
        doctor_id: doctorId,
        ordered_by: ctx.actor,
        ordered_at: nowIso(),
        override_reason: warnings.length ? override! : null,
        overridden_warnings: warnings.length ? warnings : null,
        stop: null,
        doses: [],
      };
      a.orders.push(o);
      auditCtx(ctx, { action: "medication_order.placed", resource_type: "medication_order", resource_id: o.id, patient_id: a.patient_id, details: { admission: a.id, route: o.route, as_needed: o.as_needed, overridden: kinds } });
      return created(medicationOrderView(a, o));
    },
    CARE,
  ),

  route(
    "post",
    "/admissions/:admissionId/medications/:orderId/stop",
    (ctx: Ctx) => {
      const a = getAdmission(ctx);
      const o = getOrder(a, ctx);
      const v = new Validator(ctx.body);
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      v.done();
      ctx.require("prescriptions:write");
      const doctorId = requireAnyDoctor(ctx, STOP_WHO);
      if (o.ordered_by.id !== ctx.user.id && a.doctor_id !== doctorId) throw forbidden(STOP_WHO);
      requireAdmitted(a);
      if (o.stop) throw badRequest("This medicine order is already stopped");
      o.stop = { reason: reason!, stopped_by: ctx.actor, stopped_at: nowIso() };
      auditCtx(ctx, { action: "medication_order.stopped", resource_type: "medication_order", resource_id: o.id, patient_id: a.patient_id });
      return medicationOrderView(a, o);
    },
    CARE,
  ),

  route(
    "post",
    "/admissions/:admissionId/medications/:orderId/doses",
    (ctx: Ctx) => {
      const a = getAdmission(ctx);
      const o = getOrder(a, ctx);
      const v = new Validator(ctx.body);
      const status = v.oneOf("status", DOSES, { required: true });
      const givenAt = pastInstant(v, "at");
      const note = v.str("note", { min: 1, max: 300 });
      if (status && status !== "given" && !note) v.push("value_error", [], "Value error, say why a dose was held or refused (note)", ctx.body);
      v.done();
      ctx.require("nursing:write");
      const at = givenAt ?? nowIso();
      if (parseInstant(at)! < parseInstant(o.ordered_at)!) throw badRequest("A dose can't be charted before its order was written");
      requireAdmitted(a);
      if (o.stop) throw badRequest("This medicine order was stopped");
      const d = { id: uuid(), status: status!, at, note: note ?? null, recorded_by: ctx.actor, recorded_at: nowIso(), withdrawal: null };
      o.doses.push(d);
      auditCtx(ctx, { action: "medication_dose.charted", resource_type: "medication_dose", resource_id: d.id, patient_id: a.patient_id, details: { order: o.id, status } });
      return created(d);
    },
    CARE,
  ),

  route(
    "post",
    "/admissions/:admissionId/medications/:orderId/doses/:doseId/withdrawal",
    (ctx: Ctx) => {
      const a = getAdmission(ctx);
      const o = getOrder(a, ctx);
      const v = new Validator(ctx.body);
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      v.done();
      ctx.require("nursing:write");
      const d = o.doses.find((x) => x.id === ctx.params.doseId);
      if (!d) throw notFound("Dose not found");
      if (d.recorded_by.id !== ctx.user.id) throw forbidden("Only whoever charted this dose can withdraw it");
      if (d.withdrawal) throw badRequest("This dose was already withdrawn");
      d.withdrawal = { reason: reason!, withdrawn_by: ctx.actor, withdrawn_at: nowIso() };
      auditCtx(ctx, { action: "medication_dose.withdrawn", resource_type: "medication_dose", resource_id: d.id, patient_id: a.patient_id });
      return d;
    },
    CARE,
  ),

  /* ------------------------------------------------------- the pharmacy */

  route(
    "get",
    "/pharmacy/ward-orders",
    (ctx: Ctx) => {
      const rows = db.admissions
        .filter((a) => a.status === "admitted")
        .sort((x, y) => x.id.localeCompare(y.id))
        .flatMap((a) =>
          a.orders
            .filter((o) => !o.stop)
            .sort((x, y) => x.ordered_at.localeCompare(y.ordered_at))
            .map((o) => ({ a, o })),
        );
      const result = page(ctx, rows, ({ a, o }): WardOrder => ({
        id: o.id,
        admission_id: a.id,
        admission_number: a.number,
        patient: patientRef(a.patient_id),
        medicine: medicineRef(o.medicine_id),
        dose: o.dose,
        route: o.route,
        frequency: o.frequency,
        as_needed: o.as_needed,
        ordered_at: o.ordered_at,
        supplied: suppliedFor(o.id),
      }));
      for (const id of new Set(result.items.map((o) => o.patient.id))) {
        auditCtx(ctx, { action: "medication_order.listed_for_supply", patient_id: id });
      }
      return result;
    },
    { perms: ["pharmacy:dispense", "prescriptions:read"] },
  ),

  route(
    "post",
    "/pharmacy/ward-supplies",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const admissionId = v.uuid("admission_id", { required: true });
      const list = v.list("items", { required: true, min: 1, max: 30 }) ?? [];
      const wanted = new Map<string, number>();
      list.forEach((raw, i) => {
        const iv = new Validator((raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>, ["body", "items", i], v.errors);
        const id = iv.uuid("medication_order_id", { required: true });
        const quantity = iv.int("quantity", { required: true, min: 1, max: 100_000 });
        if (id && quantity) wanted.set(id, (wanted.get(id) ?? 0) + quantity);
      });
      v.done();
      const a = byId(db.admissions, admissionId!);
      if (!a) throw notFound("Admission not found");
      requireAdmitted(a);
      const d = supplyWard(a, wanted, ctx.actor, Date.now());
      auditCtx(ctx, { action: "pharmacy.supplied_ward", resource_type: "dispensation", resource_id: d.id, patient_id: a.patient_id, details: { admission: a.id, lines: d.lines.length } });
      return created(dispensationView(d));
    },
    { perms: ["pharmacy:dispense", "prescriptions:read"] },
  ),
];

/** The running orders of the current stay. */
overviewParts.wardMedicines = (p) => {
  const a = openAdmissionOf(p.id);
  return a ? a.orders.filter((o) => !o.stop).map((o) => medicationOrderView(a, o)) : [];
};
