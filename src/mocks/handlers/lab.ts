/**
 * The laboratory (guide 3.0, 3.17), as the backend's `lab_catalogue.py`, `lab_order.py`
 * and `lab_result.py`: the test catalogue with reference ranges by sex and age, orders
 * (from a consultation, or the front desk for an outside doctor's paper), billing,
 * samples, results entered by the lab and verified by a second person (append-only
 * versions), abnormal results the ordering doctor acknowledges, and the printed report.
 *
 * Who sees results (backend `result_view`): the lab (`lab:process`/`lab:verify`) the
 * latest version, clinicians (`lab:read`) the latest verified one, anyone else none.
 */
import { config } from "@/config";
import type {
  AbnormalResult,
  LabAgeUnit,
  LabItemStatus,
  LabOrder,
  LabOrderItem,
  LabParameter,
  LabPriority,
  LabRange,
  LabResultVersion,
  LabTest,
  LabValue,
  ParameterKind,
  RecentLabResult,
  SampleType,
} from "@/api/types";
import { actingDoctorId, byId, createInvoice, invoiceFigures, labValueOf, mustFind, nextNumber, type NewLine } from "../domain";
import { badRequest, conflict, fail, forbidden } from "../lib/errors";
import { created, page, route, type Ctx } from "../lib/http";
import { cents, MAX_MONEY_CENTS } from "../lib/money";
import { pdfDocument, pdfResponse, type PdfLine } from "../lib/pdf";
import { uuid } from "../lib/random";
import { dayOf, nowIso, today } from "../lib/time";
import { queryBool, querySearch, Validator } from "../lib/validate";
import { db, type LabItemRow, type LabOrderRow, type LabTestRow, type PatientRow } from "../store";
import { patientRef, staffSummary } from "../views";
import { getConsultation, requireAuthor } from "./clinical";
import { getAdmission, requireAdmitted } from "./admissions";
import { auditCtx, getDoctor, requireBasedOn } from "./guards";
import { mergeTables, overviewParts, recordParts, requireNotMerged } from "./patient-chart";
import { getPatient } from "./patients";
import { requireAnyDoctor } from "./ward-care";

const SAMPLE_TYPES: readonly SampleType[] = ["blood", "urine", "stool", "sputum", "swab", "body_fluid", "other"];
const KINDS: readonly ParameterKind[] = ["numeric", "text"];
const AGE_UNITS: readonly LabAgeUnit[] = ["days", "months", "years"];
const PRIORITIES: readonly LabPriority[] = ["routine", "urgent"];
const STATUSES: readonly LabItemStatus[] = ["ordered", "collected", "entered", "verified", "cancelled"];
const OPEN: readonly LabItemStatus[] = ["ordered", "collected", "entered"];
const CODE = /^[A-Z0-9][A-Z0-9-]{1,29}$/;
const PLAIN_NUMBER = /^-?\d{1,10}(\.\d{1,4})?$/;

const CATALOGUE_READERS = ["lab:read", "lab:order", "lab:process", "lab:manage"];
const ORDER_READERS = ["lab:read", "lab:order", "lab:process", "lab:verify"];
const RESULT_READERS = ["lab:read", "lab:process", "lab:verify"];

export const DUPLICATE_TEST = "A lab test with this code or name already exists";

type View = "none" | "verified" | "latest";

/** What of the results this reader may see (backend `LabOrderService.result_view`). */
export function labResultView(perms: Set<string>): View {
  if (perms.has("lab:process") || perms.has("lab:verify")) return "latest";
  if (perms.has("lab:read")) return "verified";
  return "none";
}

const readsOrders = (perms: Set<string>) => ORDER_READERS.some((p) => perms.has(p));

/* ------------------------------------------------------------------ views */

export function labTestView(t: LabTestRow): LabTest {
  const { service_id, ...rest } = t;
  const s = byId(db.services, service_id);
  return {
    ...rest,
    service: { id: service_id, code: s?.code ?? "", price: s?.price ?? "0.00", is_active: !!s?.is_active },
  };
}

const testSummary = (id: string) => {
  const t = byId(db.labTests, id);
  return { id, code: t?.code ?? "", name: t?.name ?? "Unknown test", sample_type: t?.sample_type ?? "other" };
};

const latestVerified = (item: LabItemRow) => [...item.versions].reverse().find((v) => v.verification) ?? null;

function itemView(item: LabItemRow, view: View): LabOrderItem {
  const { lab_test_id, versions, ...rest } = item;
  const result = view === "latest" ? (versions.at(-1) ?? null) : view === "verified" ? latestVerified(item) : null;
  return { ...rest, lab_test: testSummary(lab_test_id), result };
}

export function labOrderView(o: LabOrderRow, view: View, stripped = false): LabOrder {
  const { patient_id, doctor_id, invoice_id, items, ...rest } = o;
  const inv = invoice_id ? byId(db.invoices, invoice_id) : undefined;
  const order: LabOrder = {
    ...rest,
    patient: patientRef(patient_id),
    ordering_doctor: staffSummary(doctor_id),
    invoice: inv ? { id: inv.id, number: inv.number, status: invoiceFigures(inv).status } : null,
    items: items.map((i) => itemView(i, view)),
  };
  if (!stripped) return order;
  return {
    ...order,
    clinical_info: null,
    items: order.items.map((i) => ({
      ...i,
      cancel_reason: null,
      result: null,
      rejections: i.rejections.map((r) => ({ ...r, reason: null })),
    })),
  };
}

/** The order as this reader may see it (backend `shown`). */
function shown(ctx: Ctx, o: LabOrderRow): LabOrder {
  return labOrderView(o, labResultView(ctx.perms), !readsOrders(ctx.perms));
}

export const isAbnormal = (v: LabResultVersion) => v.values.some((x) => x.flag === "low" || x.flag === "high");

/* --------------------------------------------------------------- catalogue */

export const getLabTest = (id: string) => mustFind(db.labTests, id, "Lab test not found");

const readLimit = (v: Validator, field: string) => v.decimal(field, { places: 4, min: -1e10, max: 1e10 });

function readParameters(v: Validator): Omit<LabParameter, "id">[] | undefined {
  const raw = v.list("parameters", { required: true, min: 1, max: 60 });
  if (!raw) return undefined;
  const out = raw.map((item, i) => {
    const pv = new Validator((item && typeof item === "object" ? item : {}) as Record<string, unknown>, ["body", "parameters", i], v.errors);
    const name = pv.str("name", { required: true, min: 1, max: 100 });
    const unit = pv.str("unit", { min: 1, max: 30 });
    const kind = pv.oneOf("kind", KINDS) ?? "numeric";
    const low = readLimit(pv, "reference_low");
    const high = readLimit(pv, "reference_high");
    const text = pv.str("reference_text", { min: 1, max: 100 });
    const rawRanges = pv.list("ranges", { max: 20 }) ?? [];
    const ranges: LabRange[] = rawRanges.map((r, j) => {
      const rv = new Validator((r && typeof r === "object" ? r : {}) as Record<string, unknown>, ["body", "parameters", i, "ranges", j], v.errors);
      const sex = rv.oneOf("sex", ["male", "female"] as const);
      const unitOfAge = rv.oneOf("age_unit", AGE_UNITS) ?? "years";
      const from = rv.int("age_from", { min: 0, max: 36500 }) ?? 0;
      const to = rv.int("age_to", { min: 1, max: 36500 });
      const rl = readLimit(rv, "reference_low");
      const rh = readLimit(rv, "reference_high");
      const rt = rv.str("reference_text", { min: 1, max: 100 });
      if (rl == null && rh == null) rv.rule("a range needs reference_low, reference_high or both");
      else if (rl != null && rh != null && rl > rh) rv.rule("reference_low can't be above reference_high");
      else if (to != null && to <= from) rv.rule("age_to must be above age_from");
      return {
        sex: sex ?? null,
        age_unit: unitOfAge,
        age_from: from,
        age_to: to ?? null,
        reference_low: rl ?? null,
        reference_high: rh ?? null,
        reference_text: rt ?? null,
      };
    });
    if (kind === "text" && (low != null || high != null)) pv.rule("text parameters have no numeric reference limits");
    else if (kind === "text" && ranges.length) pv.rule("text parameters have no reference ranges");
    else if (low != null && high != null && low > high) pv.rule("reference_low can't be above reference_high");
    return {
      position: i,
      name: name ?? "",
      unit: unit ?? null,
      kind,
      reference_low: low ?? null,
      reference_high: high ?? null,
      reference_text: text ?? null,
      ranges,
    };
  });
  const names = out.map((p) => p.name.toLowerCase());
  if (!v.errors.length && new Set(names).size !== names.length) {
    v.push("value_error", ["parameters"], "Value error, two parameters have the same name", raw);
  }
  return out;
}

function requireLabService(serviceId: string, test: LabTestRow | null) {
  const s = byId(db.services, serviceId);
  if (!s || !s.is_active || s.category !== "laboratory") {
    throw badRequest("The service must be an active laboratory service from the price list");
  }
  if (db.labTests.some((t) => t !== test && t.service_id === serviceId)) {
    throw conflict("That service already bills another lab test");
  }
}

/* ---------------------------------------------------------------- orders */

export const getLabOrder = (id: string) => mustFind(db.labOrders, id, "Lab order not found");

function requireItem(o: LabOrderRow, itemId: string): LabItemRow {
  const item = o.items.find((i) => i.id === itemId);
  if (!item) throw fail(404, "That test isn't on this order");
  return item;
}

function readOrder(ctx: Ctx, referred: boolean) {
  const v = new Validator(ctx.body);
  const ids = v.uuids("test_ids", { required: true });
  if (ids && (ids.length < 1 || ids.length > 30)) {
    v.push(ids.length < 1 ? "too_short" : "too_long", ["test_ids"], ids.length < 1 ? "List should have at least 1 item after validation, not 0" : `List should have at most 30 items after validation, not ${ids.length}`, ids);
  } else if (ids && new Set(ids).size !== ids.length) {
    v.push("value_error", ["test_ids"], "Value error, the same test is listed twice", ids);
  }
  const priority = v.oneOf("priority", PRIORITIES) ?? "routine";
  const info = v.str("clinical_info", { max: 500 });
  const referredBy = referred ? v.str("referred_by", { required: true, min: 2, max: 200 }) : undefined;
  v.done();
  const tests = ids!.map((id) => byId(db.labTests, id));
  const unknown = ids!.filter((_, k) => !tests[k]).sort();
  if (unknown.length) throw badRequest(`Unknown lab test id(s): ${unknown.join(", ")}`);
  const closed = (tests as LabTestRow[])
    .filter((t) => !t.is_active || !byId(db.services, t.service_id)?.is_active)
    .map((t) => t.code)
    .sort();
  if (closed.length) throw badRequest(`These lab tests can't be ordered now: ${closed.join(", ")}`);
  return { tests: tests as LabTestRow[], priority, info: info || null, referredBy: referredBy ?? null };
}

function place(
  ctx: Ctx,
  input: ReturnType<typeof readOrder>,
  patientId: string,
  consultationId: string | null,
  doctorId: string | null,
  admissionId: string | null = null,
): LabOrderRow {
  const o: LabOrderRow = {
    id: uuid(),
    number: nextNumber("labOrder"),
    patient_id: patientId,
    consultation_id: consultationId,
    admission_id: admissionId,
    doctor_id: doctorId,
    referred_by: input.referredBy,
    clinical_info: input.info,
    priority: input.priority,
    ordered_by: ctx.actor,
    ordered_at: nowIso(),
    invoice_id: null,
    items: input.tests.map((t, position) => ({
      id: uuid(),
      position,
      lab_test_id: t.id,
      status: "ordered",
      collected_at: null,
      collected_by: null,
      cancelled_at: null,
      cancelled_by: null,
      cancel_reason: null,
      rejections: [],
      versions: [],
    })),
  };
  db.labOrders.push(o);
  auditCtx(ctx, {
    action: "lab_order.placed",
    resource_type: "lab_order",
    resource_id: o.id,
    patient_id: patientId,
    details: { number: o.number, admission: admissionId, tests: o.items.length, priority: o.priority },
  });
  return o;
}

/** Open orders first by urgency, then oldest first (backend worklist order). */
const worklistOrder = (a: LabOrderRow, b: LabOrderRow) =>
  (a.priority === "urgent" ? 0 : 1) - (b.priority === "urgent" ? 0 : 1) || a.ordered_at.localeCompare(b.ordered_at) || a.number.localeCompare(b.number);

/** The patient's tests with results, newest order first (the overview's 10). */
function recentResults(p: PatientRow, perms: Set<string>): RecentLabResult[] {
  const view = labResultView(perms);
  const rows: RecentLabResult[] = [];
  const orders = db.labOrders
    .filter((o) => o.patient_id === p.id)
    .sort((a, b) => b.ordered_at.localeCompare(a.ordered_at) || b.number.localeCompare(a.number));
  for (const o of orders) {
    for (const item of o.items) {
      const shownVersion = view === "latest" ? item.versions.at(-1) : latestVerified(item);
      if (!shownVersion) continue;
      rows.push({
        id: item.id,
        lab_test: testSummary(item.lab_test_id),
        status: item.status,
        collected_at: item.collected_at,
        result: {
          version: shownVersion.version,
          values: shownVersion.values,
          comment: shownVersion.comment,
          recorded_at: shownVersion.recorded_at,
          verification: shownVersion.verification,
        },
        order: { id: o.id, number: o.number, priority: o.priority, ordered_at: o.ordered_at },
      });
      if (rows.length === 10) return rows;
    }
  }
  return rows;
}

overviewParts.recentLabResults = recentResults;
recordParts.lab_orders = (p: PatientRow) =>
  db.labOrders.filter((o) => o.patient_id === p.id).map((o) => labOrderView(o, "latest"));
mergeTables.lab_orders = () => db.labOrders;

function abnormalOf(o: LabOrderRow, item: LabItemRow): AbnormalResult | null {
  const v = latestVerified(item);
  if (!v || !v.verification || !isAbnormal(v)) return null;
  return {
    lab_order_id: o.id,
    lab_order_number: o.number,
    priority: o.priority,
    item_id: item.id,
    patient: patientRef(o.patient_id),
    lab_test: testSummary(item.lab_test_id),
    version: v.version,
    verified_by: v.verification.verified_by,
    verified_at: v.verification.verified_at,
    abnormal_values: v.values.filter((x) => x.flag === "low" || x.flag === "high"),
    acknowledgement: v.acknowledgement,
  };
}

/** Numbers for the report: "12.5", "17". */
const num = (n: number | null) => (n == null ? "" : String(n));
function reference(x: LabValue) {
  if (x.reference_text) return x.reference_text;
  if (x.reference_low != null && x.reference_high != null) return `${num(x.reference_low)} - ${num(x.reference_high)}`;
  if (x.reference_high != null) return `up to ${num(x.reference_high)}`;
  if (x.reference_low != null) return `at least ${num(x.reference_low)}`;
  return "";
}

export const labHandlers = [
  /* ------------------------------------------------------------ catalogue */
  route(
    "get",
    "/lab-tests",
    (ctx: Ctx) => {
      ctx.requireAny(...CATALOGUE_READERS);
      const q = querySearch(ctx.query)?.toLowerCase();
      const rows = db.labTests
        .filter((t) => (queryBool(ctx.query, "include_inactive") || t.is_active) && (!q || t.code.toLowerCase().includes(q) || t.name.toLowerCase().includes(q)))
        .sort((a, b) => a.name.localeCompare(b.name));
      return page(ctx, rows, labTestView);
    },
    {},
  ),

  route(
    "get",
    "/lab-tests/:testId",
    (ctx: Ctx) => {
      ctx.requireAny(...CATALOGUE_READERS);
      return labTestView(getLabTest(ctx.params.testId));
    },
    {},
  ),

  route(
    "post",
    "/lab-tests",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const code = v.str("code", { required: true, upper: true, pattern: CODE });
      const name = v.str("name", { required: true, min: 2, max: 200 });
      const sampleType = v.oneOf("sample_type", SAMPLE_TYPES, { required: true });
      const serviceId = v.uuid("service_id", { required: true });
      const parameters = readParameters(v);
      v.done();
      if (db.labTests.some((t) => t.code === code || t.name.toLowerCase() === name!.toLowerCase())) throw conflict(DUPLICATE_TEST);
      requireLabService(serviceId!, null);
      const row: LabTestRow = {
        id: uuid(),
        code: code!,
        name: name!,
        sample_type: sampleType!,
        service_id: serviceId!,
        parameters: parameters!.map((p) => ({ ...p, id: uuid() })),
        is_active: true,
        created_at: nowIso(),
      };
      db.labTests.push(row);
      auditCtx(ctx, { action: "lab_test.created", resource_type: "lab_test", resource_id: row.id, details: { code: row.code } });
      return created(labTestView(row));
    },
    { perms: ["lab:manage"] },
  ),

  route(
    "patch",
    "/lab-tests/:testId",
    (ctx: Ctx) => {
      const t = getLabTest(ctx.params.testId);
      const v = new Validator(ctx.body);
      const name = v.str("name", { notNull: true, min: 2, max: 200 });
      const sampleType = v.oneOf("sample_type", SAMPLE_TYPES, { notNull: true });
      const serviceId = v.uuid("service_id", { notNull: true });
      const parameters = v.has("parameters") ? readParameters(v) : undefined;
      const active = v.bool("is_active", { notNull: true });
      v.done();
      if (name && db.labTests.some((x) => x !== t && x.name.toLowerCase() === name.toLowerCase())) throw conflict(DUPLICATE_TEST);
      if (serviceId) requireLabService(serviceId, t);
      const changed = Object.keys(ctx.body);
      if (name) t.name = name;
      if (sampleType) t.sample_type = sampleType;
      if (serviceId) t.service_id = serviceId;
      if (parameters) t.parameters = parameters.map((p) => ({ ...p, id: uuid() }));
      if (active != null) t.is_active = active;
      auditCtx(ctx, { action: "lab_test.updated", resource_type: "lab_test", resource_id: t.id, details: { fields: changed } });
      return labTestView(t);
    },
    { perms: ["lab:manage"] },
  ),

  /* -------------------------------------------------------------- ordering */
  route(
    "post",
    "/consultations/:consultationId/lab-orders",
    (ctx: Ctx) => {
      const c = getConsultation(ctx.params.consultationId);
      ctx.require("lab:order");
      requireAuthor(ctx, c, "order tests for this visit");
      const input = readOrder(ctx, false);
      const appt = byId(db.appointments, c.appointment_id)!;
      return created(shown(ctx, place(ctx, input, appt.patient_id, c.id, appt.doctor_id)));
    },
    {},
  ),

  // Any doctor on the ward, while the patient is in; they become the ordering doctor.
  route(
    "post",
    "/admissions/:admissionId/lab-orders",
    (ctx: Ctx) => {
      const a = getAdmission(ctx);
      const input = readOrder(ctx, false);
      const doctorId = requireAnyDoctor(ctx, "Only a doctor (an active doctor's linked account) can order this");
      requireAdmitted(a);
      return created(shown(ctx, place(ctx, input, a.patient_id, null, doctorId, a.id)));
    },
    { perms: ["lab:order"] },
  ),

  route(
    "post",
    "/patients/:patientId/lab-orders",
    (ctx: Ctx) => {
      const p = getPatient(ctx.params.patientId);
      const input = readOrder(ctx, true);
      requireNotMerged(p);
      return created(shown(ctx, place(ctx, input, p.id, null, null)));
    },
    { perms: ["lab:order"] },
  ),

  /* --------------------------------------------------------------- reading */
  route(
    "get",
    "/patients/:patientId/lab-orders",
    (ctx: Ctx) => {
      ctx.requireAny(...ORDER_READERS);
      const p = getPatient(ctx.params.patientId);
      const rows = db.labOrders
        .filter((o) => o.patient_id === p.id)
        .sort((a, b) => b.ordered_at.localeCompare(a.ordered_at) || b.number.localeCompare(a.number));
      auditCtx(ctx, { action: "lab_order.listed", resource_type: "patient", resource_id: p.id, patient_id: p.id });
      return page(ctx, rows, (o) => shown(ctx, o));
    },
    {},
  ),

  route(
    "get",
    "/lab-orders",
    (ctx: Ctx) => {
      const wanted = ctx.query.getAll("status");
      const bad = wanted.find((s) => !STATUSES.includes(s as LabItemStatus));
      if (bad) throw fail(422, `status must be one of ${STATUSES.join(", ")}`);
      const statuses = wanted.length ? wanted : OPEN;
      const priority = ctx.query.get("priority");
      const rows = db.labOrders
        .filter((o) => o.items.some((i) => statuses.includes(i.status)) && (!priority || o.priority === priority))
        .sort(worklistOrder);
      auditCtx(ctx, { action: "lab_order.worklist_viewed", resource_type: null, resource_id: null, details: { statuses: [...statuses].sort() } });
      return page(ctx, rows, (o) => labOrderView(o, "none"));
    },
    { perms: ["lab:process"] },
  ),

  route(
    "get",
    "/lab-orders/:orderId",
    (ctx: Ctx) => {
      ctx.requireAny(...ORDER_READERS);
      const o = getLabOrder(ctx.params.orderId);
      auditCtx(ctx, { action: "lab_order.viewed", resource_type: "lab_order", resource_id: o.id, patient_id: o.patient_id });
      return shown(ctx, o);
    },
    {},
  ),

  route(
    "get",
    "/lab-orders/:orderId/items/:itemId/results",
    (ctx: Ctx): LabResultVersion[] => {
      ctx.requireAny(...RESULT_READERS);
      const o = getLabOrder(ctx.params.orderId);
      const item = requireItem(o, ctx.params.itemId);
      auditCtx(ctx, { action: "lab_result.viewed", resource_type: "lab_order_item", resource_id: item.id, patient_id: o.patient_id });
      return labResultView(ctx.perms) === "latest" ? item.versions : item.versions.filter((x) => x.verification);
    },
    {},
  ),

  /* ------------------------------------------------------- billing, the lab */
  route(
    "post",
    "/lab-orders/:orderId/invoice",
    (ctx: Ctx) => {
      const o = getLabOrder(ctx.params.orderId);
      const v = new Validator(ctx.body);
      const discount = v.money("discount_amount");
      const reason = v.str("discount_reason", { min: 3, max: 500 });
      v.done();
      const current = o.invoice_id ? byId(db.invoices, o.invoice_id) : undefined;
      if (current && !current.void) throw badRequest("This order is already billed");
      const billable = o.items.filter((i) => i.status !== "cancelled");
      if (!billable.length) throw badRequest("Every test on this order is cancelled: nothing to bill");
      const services = billable.map((i) => byId(db.services, getLabTest(i.lab_test_id).service_id)!);
      const closed = services.filter((s) => !s.is_active).map((s) => s.code);
      if (closed.length) throw badRequest(`These services are no longer billable: ${closed.join(", ")}`);
      const discountCents = cents(discount ?? "0");
      if (discountCents > 0) {
        ctx.require("billing:discount");
        if (!reason) throw badRequest("A discount needs a reason");
      }
      const lines: NewLine[] = services.map((s) => ({
        service_id: s.id,
        medicine_id: null,
        description: s.name,
        quantity: 1,
        unit_price: s.price,
        category: s.category,
      }));
      const subtotal = lines.reduce((sum, l) => sum + cents(l.unit_price), 0);
      if (discountCents > subtotal) throw badRequest("The discount can't be more than the subtotal");
      if (subtotal - discountCents > MAX_MONEY_CENTS) throw badRequest("The invoice total is too large");
      const c = o.consultation_id ? byId(db.consultations, o.consultation_id) : undefined;
      const inv = createInvoice({
        patient_id: o.patient_id,
        appointment_id: c?.appointment_id ?? null,
        lines,
        discount_cents: discountCents,
        discount_reason: reason ?? null,
        issued_by: ctx.actor,
        at: Date.now(),
        admission_id: o.admission_id,
      });
      o.invoice_id = inv.id;
      auditCtx(ctx, {
        action: "lab_order.billed",
        resource_type: "lab_order",
        resource_id: o.id,
        patient_id: o.patient_id,
        details: { invoice: inv.number, tests: billable.length },
      });
      return shown(ctx, o);
    },
    { perms: ["billing:collect"] },
  ),

  route(
    "post",
    "/lab-orders/:orderId/collect",
    (ctx: Ctx) => {
      const o = getLabOrder(ctx.params.orderId);
      const v = new Validator(ctx.body);
      const ids = v.uuids("item_ids", { required: true });
      if (ids && (ids.length < 1 || ids.length > 30)) v.push("too_short", ["item_ids"], "List should have at least 1 item after validation, not 0", ids);
      else if (ids && new Set(ids).size !== ids.length) v.push("value_error", ["item_ids"], "Value error, the same item is listed twice", ids);
      v.done();
      const inv = o.invoice_id ? byId(db.invoices, o.invoice_id) : undefined;
      if (!inv || inv.void) throw badRequest("Bill this order before collecting samples");
      const items = o.items.filter((i) => ids!.includes(i.id));
      const unknown = ids!.filter((id) => !items.some((i) => i.id === id)).sort();
      if (unknown.length) throw badRequest(`Unknown item id(s): ${unknown.join(", ")}`);
      const waiting = items.filter((i) => i.status !== "ordered").map((i) => getLabTest(i.lab_test_id).code).sort();
      if (waiting.length) throw badRequest(`These tests aren't waiting for a sample: ${waiting.join(", ")}`);
      const now = nowIso();
      for (const i of items) {
        i.status = "collected";
        i.collected_at = now;
        i.collected_by = ctx.actor;
      }
      auditCtx(ctx, { action: "lab_order.collected", resource_type: "lab_order", resource_id: o.id, patient_id: o.patient_id, details: { items: items.map((i) => i.id) } });
      return shown(ctx, o);
    },
    { perms: ["lab:process"] },
  ),

  route(
    "post",
    "/lab-orders/:orderId/items/:itemId/sample-rejection",
    (ctx: Ctx) => {
      const o = getLabOrder(ctx.params.orderId);
      const v = new Validator(ctx.body);
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      v.done();
      const item = requireItem(o, ctx.params.itemId);
      if (item.status !== "collected" || item.versions.length) throw badRequest("Only a collected sample with no results yet can be rejected");
      item.rejections.push({
        reason: reason!,
        collected_at: item.collected_at!,
        collected_by: item.collected_by!,
        rejected_by: ctx.actor,
        rejected_at: nowIso(),
      });
      item.status = "ordered";
      item.collected_at = null;
      item.collected_by = null;
      auditCtx(ctx, { action: "lab_order.sample_rejected", resource_type: "lab_order", resource_id: o.id, patient_id: o.patient_id, details: { item: item.id } });
      return shown(ctx, o);
    },
    { perms: ["lab:process"] },
  ),

  route(
    "post",
    "/lab-orders/:orderId/items/:itemId/cancel",
    (ctx: Ctx) => {
      ctx.requireAny("lab:order", "lab:process");
      const o = getLabOrder(ctx.params.orderId);
      const v = new Validator(ctx.body);
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      v.done();
      const item = requireItem(o, ctx.params.itemId);
      if (item.status === "cancelled") throw badRequest("This test is already cancelled");
      if (item.status !== "ordered" && item.status !== "collected") throw badRequest("Tests with results can't be cancelled");
      const was = item.status;
      item.status = "cancelled";
      item.cancelled_at = nowIso();
      item.cancelled_by = ctx.actor;
      item.cancel_reason = reason!;
      auditCtx(ctx, { action: "lab_order.item_cancelled", resource_type: "lab_order", resource_id: o.id, patient_id: o.patient_id, details: { item: item.id, was } });
      return shown(ctx, o);
    },
    {},
  ),

  route(
    "post",
    "/lab-orders/:orderId/items/:itemId/results",
    (ctx: Ctx) => {
      const o = getLabOrder(ctx.params.orderId);
      const v = new Validator(ctx.body);
      const raw = v.list("values", { required: true, min: 1, max: 60 }) ?? [];
      const given = raw.map((x, i) => {
        const iv = new Validator((x && typeof x === "object" ? x : {}) as Record<string, unknown>, ["body", "values", i], v.errors);
        return { parameter_id: iv.uuid("parameter_id", { required: true }), value: iv.str("value", { required: true, min: 1, max: 200 }) };
      });
      const comment = v.str("comment", { max: 1000 });
      const based = v.int("based_on_version", { min: 0 }) ?? 0;
      const reason = v.str("change_reason", { min: 3, max: 500 });
      if (!v.errors.length && new Set(given.map((g) => g.parameter_id)).size !== given.length) {
        v.push("value_error", ["values"], "Value error, the same parameter is listed twice", raw);
      }
      v.done();
      const item = requireItem(o, ctx.params.itemId);
      if (item.status === "ordered") throw badRequest("Collect the sample before entering results");
      if (item.status === "cancelled") throw badRequest("This test is cancelled");
      const current = item.versions.at(-1);
      if (!current) {
        if (based !== 0) throw badRequest("There are no results to amend yet: send based_on_version 0");
      } else {
        requireBasedOn(current.version, based, "result");
        if (!reason) throw badRequest("Amending results needs a change_reason");
      }
      const test = getLabTest(item.lab_test_id);
      const byParam = new Map(given.map((g) => [g.parameter_id!, g.value!]));
      const unknown = [...byParam.keys()].filter((id) => !test.parameters.some((p) => p.id === id)).sort();
      if (unknown.length) throw badRequest(`Unknown parameter id(s): ${unknown.join(", ")}`);
      const missingNames = test.parameters.filter((p) => !byParam.has(p.id)).map((p) => p.name);
      if (missingNames.length) throw badRequest(`Missing results for: ${missingNames.join(", ")}`);
      const patient = getPatient(o.patient_id);
      const sampleDay = dayOf(item.collected_at ?? o.ordered_at);
      const values: LabValue[] = test.parameters.map((p) => {
        const value = byParam.get(p.id)!;
        if (p.kind === "numeric" && !PLAIN_NUMBER.test(value)) {
          throw badRequest(`${p.name} needs a plain number (up to 10 digits, and 4 after the point)`);
        }
        return labValueOf(p, value, patient, sampleDay);
      });
      const version: LabResultVersion = {
        version: (current?.version ?? 0) + 1,
        values,
        comment: comment || null,
        change_reason: current ? reason! : null,
        recorded_by: ctx.actor,
        recorded_at: nowIso(),
        verification: null,
        acknowledgement: null,
      };
      item.versions.push(version);
      item.status = "entered";
      auditCtx(ctx, {
        action: "lab_result.entered",
        resource_type: "lab_order_item",
        resource_id: item.id,
        patient_id: o.patient_id,
        details: { order: o.number, version: version.version },
      });
      return created(shown(ctx, o));
    },
    { perms: ["lab:process"] },
  ),

  route(
    "post",
    "/lab-orders/:orderId/items/:itemId/verify",
    (ctx: Ctx) => {
      const o = getLabOrder(ctx.params.orderId);
      const v = new Validator(ctx.body);
      const version = v.int("version", { required: true, min: 1 });
      v.done();
      const item = requireItem(o, ctx.params.itemId);
      if (item.status === "verified") throw badRequest("These results are already verified");
      const current = item.versions.at(-1);
      if (item.status !== "entered" || !current) throw badRequest("There are no results waiting for verification");
      requireBasedOn(current.version, version!, "result");
      if (current.recorded_by.id === ctx.user.id) throw forbidden("Results must be verified by someone other than whoever entered them");
      current.verification = { verified_by: ctx.actor, verified_at: nowIso() };
      item.status = "verified";
      auditCtx(ctx, {
        action: "lab_result.verified",
        resource_type: "lab_order_item",
        resource_id: item.id,
        patient_id: o.patient_id,
        details: { order: o.number, version: current.version, abnormal: isAbnormal(current) && !!o.doctor_id },
      });
      return shown(ctx, o);
    },
    { perms: ["lab:verify"] },
  ),

  route(
    "post",
    "/lab-orders/:orderId/items/:itemId/acknowledge",
    (ctx: Ctx) => {
      ctx.requireAny(...RESULT_READERS);
      const o = getLabOrder(ctx.params.orderId);
      const v = new Validator(ctx.body);
      const version = v.int("version", { required: true, min: 1 });
      v.done();
      const item = requireItem(o, ctx.params.itemId);
      if (!o.doctor_id || actingDoctorId(ctx.user.id) !== o.doctor_id) {
        throw forbidden("Only the doctor who ordered this test can acknowledge its results");
      }
      const verified = latestVerified(item);
      if (!verified) throw badRequest("These results aren't verified yet");
      requireBasedOn(verified.version, version!, "result");
      if (!isAbnormal(verified)) throw badRequest("These results are within their reference ranges");
      if (verified.acknowledgement) throw badRequest("These results are already acknowledged");
      verified.acknowledgement = { acknowledged_by: ctx.actor, acknowledged_at: nowIso() };
      auditCtx(ctx, {
        action: "lab_result.acknowledged",
        resource_type: "lab_order_item",
        resource_id: item.id,
        patient_id: o.patient_id,
        details: { order: o.number, version: verified.version },
      });
      return shown(ctx, o);
    },
    {},
  ),

  route(
    "get",
    "/lab-results/abnormal",
    (ctx: Ctx) => {
      ctx.requireAny(...RESULT_READERS);
      const asked = ctx.query.get("doctor_id");
      let doctorId: string;
      if (asked) {
        doctorId = getDoctor(asked).id;
      } else {
        const mine = actingDoctorId(ctx.user.id);
        if (!mine) throw badRequest("Your account isn't linked to a doctor; choose the doctor (doctor_id)");
        doctorId = mine;
      }
      const all = queryBool(ctx.query, "include_acknowledged");
      const rows = db.labOrders
        .filter((o) => o.doctor_id === doctorId)
        .flatMap((o) => o.items.map((i) => abnormalOf(o, i)))
        .filter((r): r is AbnormalResult => !!r && (all || !r.acknowledgement))
        .sort((a, b) => b.verified_at.localeCompare(a.verified_at));
      const patients = new Set(rows.map((r) => r.patient.id));
      for (const pid of patients.size ? patients : [null]) {
        auditCtx(ctx, { action: "lab_result.abnormal_listed", resource_type: "staff", resource_id: doctorId, patient_id: pid });
      }
      return page(ctx, rows, (r) => r);
    },
    {},
  ),

  route(
    "get",
    "/lab-orders/:orderId/pdf",
    (ctx: Ctx) => {
      ctx.requireAny(...RESULT_READERS);
      const o = getLabOrder(ctx.params.orderId);
      const p = getPatient(o.patient_id);
      auditCtx(ctx, { action: "lab_order.printed", resource_type: "lab_order", resource_id: o.id, patient_id: o.patient_id });
      const doctor = o.doctor_id ? staffSummary(o.doctor_id)?.full_name : null;
      const lines: PdfLine[] = [
        { text: config.hospitalName, size: 16, bold: true },
        { text: `Laboratory report ${o.number}`, size: 12, gap: 6 },
        { text: `${p.full_name} (${p.patient_number}), ${p.sex}${p.date_of_birth ? `, born ${p.date_of_birth}` : ""}`, size: 10 },
        { text: `Ordered ${o.ordered_at.slice(0, 16).replace("T", " ")} by ${doctor ?? o.referred_by ?? "the front desk"}`, size: 9, rule: true },
      ];
      for (const item of o.items) {
        if (item.status === "cancelled") continue;
        const t = testSummary(item.lab_test_id);
        const v = latestVerified(item);
        lines.push({ text: `${t.name} (${t.code})`, bold: true, gap: 10 });
        if (!v) {
          lines.push({ text: "Result pending", size: 9 });
          continue;
        }
        if (v.version > 1) lines.push({ text: `Amended report (version ${v.version})${v.change_reason ? `: ${v.change_reason}` : ""}`, size: 8 });
        for (const x of v.values) {
          const flag = x.flag === "low" ? "  L" : x.flag === "high" ? "  H" : "";
          lines.push({ text: `${x.name}: ${x.value}${x.unit ? ` ${x.unit}` : ""}${flag}`, right: reference(x), size: 9 });
        }
        if (v.comment) lines.push({ text: `Comment: ${v.comment}`, size: 8 });
        lines.push({ text: `Verified by ${v.verification!.verified_by.full_name ?? "the lab"} on ${v.verification!.verified_at.slice(0, 16).replace("T", " ")}`, size: 8 });
      }
      lines.push({ text: `Printed ${today()}`, size: 8, gap: 14 });
      return pdfResponse(pdfDocument(`Lab report ${o.number}`, lines), `${o.number}.pdf`);
    },
    {},
  ),
];
