/**
 * Imaging (guide 3.16), as the backend's `imaging_catalogue.py`, `imaging_order.py` and
 * `imaging_report.py`: the exam catalogue, orders (from a consultation, or the front desk
 * for an outside doctor's paper; sided exams name their side), billing, exams done (with
 * the pregnancy question for radiation), reports written by imaging staff and signed by
 * a doctor (append-only versions), urgent findings the ordering doctor acknowledges, and
 * the printed report.
 *
 * Who sees reports (backend `report_view`): imaging staff (`imaging:perform`/`:report`)
 * the latest version, clinicians (`imaging:read`) the latest signed one, anyone else none.
 */
import { config } from "@/config";
import type {
  BodySide,
  ImagingExam,
  ImagingItemStatus,
  ImagingModality,
  ImagingOrder,
  ImagingOrderItem,
  ImagingPriority,
  ImagingReportVersion,
  RecentImagingReport,
  UrgentFinding,
} from "@/api/types";
import { actingDoctorId, byId, createInvoice, invoiceFigures, mustFind, nextNumber, type NewLine } from "../domain";
import { badRequest, conflict, fail, forbidden } from "../lib/errors";
import { created, page, route, type Ctx } from "../lib/http";
import { cents, MAX_MONEY_CENTS } from "../lib/money";
import { pdfDocument, pdfResponse, type PdfLine } from "../lib/pdf";
import { uuid } from "../lib/random";
import { ageOn, nowIso, today } from "../lib/time";
import { queryBool, querySearch, Validator } from "../lib/validate";
import { db, type ImagingExamRow, type ImagingItemRow, type ImagingOrderRow, type PatientRow } from "../store";
import { patientRef, staffSummary } from "../views";
import { getConsultation, requireAuthor } from "./clinical";
import { getAdmission, requireAdmitted } from "./admissions";
import { auditCtx, getDoctor, requireBasedOn } from "./guards";
import { mergeTables, overviewParts, recordParts, requireNotMerged } from "./patient-chart";
import { getPatient } from "./patients";
import { requireAnyDoctor } from "./ward-care";

const MODALITIES: readonly ImagingModality[] = ["xray", "ultrasound", "ct", "mri", "mammography", "fluoroscopy", "other"];
const ALWAYS_RADIATION: readonly ImagingModality[] = ["xray", "ct", "mammography", "fluoroscopy"];
const SIDES: readonly BodySide[] = ["left", "right"];
const PRIORITIES: readonly ImagingPriority[] = ["routine", "urgent"];
const STATUSES: readonly ImagingItemStatus[] = ["ordered", "performed", "reported", "signed", "cancelled"];
const OPEN: readonly ImagingItemStatus[] = ["ordered", "performed", "reported"];
const CODE = /^[A-Z0-9][A-Z0-9-]{1,29}$/;
const MAX_REPORT_LINES = 200;

const IMAGING_PERMS = ["imaging:read", "imaging:order", "imaging:perform", "imaging:report", "imaging:manage"];
const ORDER_READERS = ["imaging:read", "imaging:order", "imaging:perform", "imaging:report"];
const REPORT_READERS = ["imaging:read", "imaging:perform", "imaging:report"];
const WORKERS = ["imaging:perform", "imaging:report"];

export const DUPLICATE_EXAM = "An imaging exam with this code or name already exists";
const NOT_BILLED = "Bill this order before doing its exams";
const ASK_ABOUT_PREGNANCY = "Ask about pregnancy before an exam that uses radiation, then send pregnancy_checked: true";
const ONLY_DOCTORS = "Only an active doctor can sign an imaging report, from the account linked to their staff record";

type View = "none" | "signed" | "latest";

/** What of the reports this reader may see (backend `ImagingOrderService.report_view`). */
export function imagingReportView(perms: Set<string>): View {
  if (perms.has("imaging:perform") || perms.has("imaging:report")) return "latest";
  if (perms.has("imaging:read")) return "signed";
  return "none";
}

const readsOrders = (perms: Set<string>) => ORDER_READERS.some((p) => perms.has(p));

/* ------------------------------------------------------------------ views */

export function imagingExamView(e: ImagingExamRow): ImagingExam {
  const { service_id, ...rest } = e;
  const s = byId(db.services, service_id);
  return {
    ...rest,
    service: { id: service_id, code: s?.code ?? "", price: s?.price ?? "0.00", is_active: !!s?.is_active },
  };
}

const examSummary = (id: string) => {
  const e = byId(db.imagingExams, id);
  return { id, code: e?.code ?? "", name: e?.name ?? "Unknown exam", modality: e?.modality ?? ("other" as const) };
};

const latestSigned = (item: ImagingItemRow) => [...item.versions].reverse().find((v) => v.signature) ?? null;

function itemView(item: ImagingItemRow, view: View): ImagingOrderItem {
  const { exam_id, versions, ...rest } = item;
  const report = view === "latest" ? (versions.at(-1) ?? null) : view === "signed" ? latestSigned(item) : null;
  return { ...rest, exam: examSummary(exam_id), report };
}

export function imagingOrderView(o: ImagingOrderRow, view: View, stripped = false): ImagingOrder {
  const { patient_id, doctor_id, invoice_id, items, ...rest } = o;
  const inv = invoice_id ? byId(db.invoices, invoice_id) : undefined;
  const order: ImagingOrder = {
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
    items: order.items.map((i) => ({ ...i, cancel_reason: null, pregnancy_checked: false, report: null })),
  };
}

/** The order as this reader may see it (backend `shown`). */
function shown(ctx: Ctx, o: ImagingOrderRow): ImagingOrder {
  return imagingOrderView(o, imagingReportView(ctx.perms), !readsOrders(ctx.perms));
}

/* --------------------------------------------------------------- catalogue */

export const getImagingExam = (id: string) => mustFind(db.imagingExams, id, "Imaging exam not found");

function requireImagingService(serviceId: string, exam: ImagingExamRow | null) {
  const s = byId(db.services, serviceId);
  if (!s || !s.is_active || s.category !== "imaging") {
    throw badRequest("The service must be an active imaging service from the price list");
  }
  if (db.imagingExams.some((e) => e !== exam && e.service_id === serviceId)) {
    throw conflict("That service already bills another imaging exam");
  }
}

function requireRadiation(modality: ImagingModality, usesRadiation: boolean) {
  if (ALWAYS_RADIATION.includes(modality) && !usesRadiation) {
    throw badRequest("An X-ray, CT, mammography or fluoroscopy exam always uses radiation");
  }
}

/* ---------------------------------------------------------------- orders */

export const getImagingOrder = (id: string) => mustFind(db.imagingOrders, id, "Imaging order not found");

function requireItem(o: ImagingOrderRow, itemId: string): ImagingItemRow {
  const item = o.items.find((i) => i.id === itemId);
  if (!item) throw fail(404, "That exam isn't on this order");
  return item;
}

function readOrder(ctx: Ctx, referred: boolean) {
  const v = new Validator(ctx.body);
  const raw = v.list("exams", { required: true, min: 1, max: 10 }) ?? [];
  const entries = raw.map((x, i) => {
    const ev = new Validator((x && typeof x === "object" ? x : {}) as Record<string, unknown>, ["body", "exams", i], v.errors);
    return { exam_id: ev.uuid("exam_id", { required: true }), side: ev.oneOf("side", SIDES) ?? null };
  });
  if (!v.errors.length && new Set(entries.map((e) => `${e.exam_id}/${e.side}`)).size !== entries.length) {
    v.push("value_error", ["exams"], "Value error, the same exam is listed twice", raw);
  }
  const priority = v.oneOf("priority", PRIORITIES) ?? "routine";
  const info = v.str("clinical_info", { max: 500 });
  const referredBy = referred ? v.str("referred_by", { required: true, min: 2, max: 200 }) : undefined;
  v.done();
  const exams = entries.map((e) => byId(db.imagingExams, e.exam_id!));
  const unknown = entries.filter((_, k) => !exams[k]).map((e) => e.exam_id!).sort();
  if (unknown.length) throw badRequest(`Unknown imaging exam id(s): ${[...new Set(unknown)].join(", ")}`);
  const found = exams as ImagingExamRow[];
  const closed = [...new Set(found.filter((e) => !e.is_active || !byId(db.services, e.service_id)?.is_active).map((e) => e.code))].sort();
  if (closed.length) throw badRequest(`These imaging exams can't be ordered now: ${closed.join(", ")}`);
  entries.forEach((entry, k) => {
    const exam = found[k];
    if (exam.sided && !entry.side) throw badRequest(`${exam.code} needs a side: left or right`);
    if (!exam.sided && entry.side) throw badRequest(`${exam.code} has no side`);
  });
  return {
    entries: entries.map((e, k) => ({ exam: found[k], side: e.side })),
    priority,
    info: info || null,
    referredBy: referredBy ?? null,
  };
}

function place(
  ctx: Ctx,
  input: ReturnType<typeof readOrder>,
  patientId: string,
  consultationId: string | null,
  doctorId: string | null,
  admissionId: string | null = null,
): ImagingOrderRow {
  const o: ImagingOrderRow = {
    id: uuid(),
    number: nextNumber("imagingOrder"),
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
    items: input.entries.map((e, position) => newItem(position, e.exam, e.side)),
  };
  db.imagingOrders.push(o);
  auditCtx(ctx, {
    action: "imaging_order.placed",
    resource_type: "imaging_order",
    resource_id: o.id,
    patient_id: patientId,
    details: { number: o.number, admission: admissionId, exams: o.items.length, priority: o.priority },
  });
  return o;
}

export function newItem(position: number, exam: ImagingExamRow, side: BodySide | null): ImagingItemRow {
  return {
    id: uuid(),
    position,
    exam_id: exam.id,
    exam_name: exam.name,
    side,
    status: "ordered",
    performed_at: null,
    performed_by: null,
    pregnancy_checked: false,
    cancelled_at: null,
    cancelled_by: null,
    cancel_reason: null,
    versions: [],
  };
}

/**
 * Whether an exam may not be done today without asking about pregnancy (backend
 * `needs_pregnancy_check`): radiation, a patient who isn't male, aged 10 to 55 (5 to 60
 * when the birth date is an estimate), or of unknown age.
 */
export function needsPregnancyCheck(exam: ImagingExamRow, p: PatientRow, on: string = today()): boolean {
  if (!exam.uses_radiation || p.sex === "male") return false;
  const age = ageOn(p.date_of_birth, on);
  if (age == null) return true;
  const margin = p.dob_is_estimated ? 5 : 0;
  return 10 - margin <= age && age <= 55 + margin;
}

/** At most one blank line in a row, and at most 200 lines (backend `_tidy_lines`). */
function tidyLines(v: Validator, field: string, min: number, max: number): string | undefined {
  const text = v.str(field, { required: true, min, max });
  if (text == null) return undefined;
  const lines: string[] = [];
  for (const line of text.split(/\r?\n/).map((l) => l.trimEnd())) {
    if (line || (lines.length && lines[lines.length - 1])) lines.push(line);
  }
  if (lines.length > MAX_REPORT_LINES) {
    v.push("value_error", [field], `Value error, at most ${MAX_REPORT_LINES} lines`, text);
    return undefined;
  }
  return lines.join("\n");
}

/** Open orders first by urgency, then oldest first (backend worklist order). */
const worklistOrder = (a: ImagingOrderRow, b: ImagingOrderRow) =>
  (a.priority === "urgent" ? 0 : 1) - (b.priority === "urgent" ? 0 : 1) || a.ordered_at.localeCompare(b.ordered_at) || a.number.localeCompare(b.number);

/** The patient's exams with a report, newest order first (the overview's 5). */
function recentReports(p: PatientRow, perms: Set<string>): RecentImagingReport[] {
  const view = imagingReportView(perms);
  if (view === "none") return [];
  const rows: RecentImagingReport[] = [];
  const orders = db.imagingOrders
    .filter((o) => o.patient_id === p.id)
    .sort((a, b) => b.ordered_at.localeCompare(a.ordered_at) || b.number.localeCompare(a.number));
  for (const o of orders) {
    for (const item of o.items) {
      const report = view === "latest" ? item.versions.at(-1) : latestSigned(item);
      if (!report) continue;
      rows.push({
        id: item.id,
        exam: examSummary(item.exam_id),
        exam_name: item.exam_name,
        side: item.side,
        status: item.status,
        performed_at: item.performed_at,
        report: {
          version: report.version,
          findings: report.findings,
          impression: report.impression,
          urgent_finding: report.urgent_finding,
          recorded_at: report.recorded_at,
          signature: report.signature ? { doctor: report.signature.doctor, signed_at: report.signature.signed_at } : null,
        },
        order: { id: o.id, number: o.number, priority: o.priority, ordered_at: o.ordered_at },
      });
      if (rows.length === 5) return rows;
    }
  }
  return rows;
}

overviewParts.recentImagingReports = recentReports;
recordParts.imaging_orders = (p: PatientRow) =>
  db.imagingOrders.filter((o) => o.patient_id === p.id).map((o) => imagingOrderView(o, "latest"));
mergeTables.imaging_orders = () => db.imagingOrders;

function urgentOf(o: ImagingOrderRow, item: ImagingItemRow): UrgentFinding | null {
  const v = latestSigned(item);
  if (!v || !v.signature || !v.urgent_finding) return null;
  return {
    imaging_order_id: o.id,
    imaging_order_number: o.number,
    item_id: item.id,
    patient: patientRef(o.patient_id),
    exam: examSummary(item.exam_id),
    exam_name: item.exam_name,
    side: item.side,
    version: v.version,
    impression: v.impression,
    signature: v.signature,
    acknowledgement: v.acknowledgement,
  };
}

const sideText = (side: BodySide | null) => (side ? ` (${side})` : "");
const stamp = (iso: string) => iso.slice(0, 16).replace("T", " ");

export const imagingHandlers = [
  /* ------------------------------------------------------------ catalogue */
  route(
    "get",
    "/imaging-exams",
    (ctx: Ctx) => {
      ctx.requireAny(...IMAGING_PERMS);
      const q = querySearch(ctx.query)?.toLowerCase();
      const modality = ctx.query.get("modality");
      const rows = db.imagingExams
        .filter(
          (e) =>
            (queryBool(ctx.query, "include_inactive") || e.is_active) &&
            (!modality || e.modality === modality) &&
            (!q || e.code.toLowerCase().includes(q) || e.name.toLowerCase().includes(q)),
        )
        .sort((a, b) => a.name.localeCompare(b.name));
      return page(ctx, rows, imagingExamView);
    },
    {},
  ),

  route(
    "get",
    "/imaging-exams/:examId",
    (ctx: Ctx) => {
      ctx.requireAny(...IMAGING_PERMS);
      return imagingExamView(getImagingExam(ctx.params.examId));
    },
    {},
  ),

  route(
    "post",
    "/imaging-exams",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const code = v.str("code", { required: true, upper: true, pattern: CODE });
      const name = v.str("name", { required: true, min: 2, max: 200 });
      const modality = v.oneOf("modality", MODALITIES, { required: true });
      const sided = v.bool("sided") ?? false;
      const usesRadiation = v.bool("uses_radiation", { required: true });
      const preparation = v.str("preparation", { min: 1, max: 500 });
      const serviceId = v.uuid("service_id", { required: true });
      v.done();
      if (db.imagingExams.some((e) => e.code === code || e.name.toLowerCase() === name!.toLowerCase())) throw conflict(DUPLICATE_EXAM);
      requireRadiation(modality!, usesRadiation!);
      requireImagingService(serviceId!, null);
      const row: ImagingExamRow = {
        id: uuid(),
        code: code!,
        name: name!,
        modality: modality!,
        sided,
        uses_radiation: usesRadiation!,
        preparation: preparation ?? null,
        service_id: serviceId!,
        is_active: true,
        created_at: nowIso(),
      };
      db.imagingExams.push(row);
      auditCtx(ctx, { action: "imaging_exam.created", resource_type: "imaging_exam", resource_id: row.id, details: { code: row.code } });
      return created(imagingExamView(row));
    },
    { perms: ["imaging:manage"] },
  ),

  route(
    "patch",
    "/imaging-exams/:examId",
    (ctx: Ctx) => {
      const e = getImagingExam(ctx.params.examId);
      const v = new Validator(ctx.body);
      const name = v.str("name", { notNull: true, min: 2, max: 200 });
      const modality = v.oneOf("modality", MODALITIES, { notNull: true });
      const sided = v.bool("sided", { notNull: true });
      const usesRadiation = v.bool("uses_radiation", { notNull: true });
      const preparation = v.str("preparation", { min: 1, max: 500 });
      const serviceId = v.uuid("service_id", { notNull: true });
      const active = v.bool("is_active", { notNull: true });
      v.done();
      if (name && db.imagingExams.some((x) => x !== e && x.name.toLowerCase() === name.toLowerCase())) throw conflict(DUPLICATE_EXAM);
      requireRadiation(modality ?? e.modality, usesRadiation ?? e.uses_radiation);
      if (serviceId && serviceId !== e.service_id) requireImagingService(serviceId, e);
      const changed = Object.keys(ctx.body).sort();
      if (name) e.name = name;
      if (modality) e.modality = modality;
      if (sided != null) e.sided = sided;
      if (usesRadiation != null) e.uses_radiation = usesRadiation;
      if (v.has("preparation")) e.preparation = preparation ?? null;
      if (serviceId) e.service_id = serviceId;
      if (active != null) e.is_active = active;
      auditCtx(ctx, { action: "imaging_exam.updated", resource_type: "imaging_exam", resource_id: e.id, details: { fields: changed } });
      return imagingExamView(e);
    },
    { perms: ["imaging:manage"] },
  ),

  /* -------------------------------------------------------------- ordering */
  route(
    "post",
    "/consultations/:consultationId/imaging-orders",
    (ctx: Ctx) => {
      const c = getConsultation(ctx.params.consultationId);
      ctx.require("imaging:order");
      requireAuthor(ctx, c, "order imaging for this visit");
      const input = readOrder(ctx, false);
      const appt = byId(db.appointments, c.appointment_id)!;
      return created(shown(ctx, place(ctx, input, appt.patient_id, c.id, appt.doctor_id)));
    },
    {},
  ),

  // Any doctor on the ward, while the patient is in; they become the ordering doctor.
  route(
    "post",
    "/admissions/:admissionId/imaging-orders",
    (ctx: Ctx) => {
      const a = getAdmission(ctx);
      const input = readOrder(ctx, false);
      const doctorId = requireAnyDoctor(ctx, "Only a doctor (an active doctor's linked account) can order this");
      requireAdmitted(a);
      return created(shown(ctx, place(ctx, input, a.patient_id, null, doctorId, a.id)));
    },
    { perms: ["imaging:order"] },
  ),

  route(
    "post",
    "/patients/:patientId/imaging-orders",
    (ctx: Ctx) => {
      const p = getPatient(ctx.params.patientId);
      const input = readOrder(ctx, true);
      requireNotMerged(p);
      return created(shown(ctx, place(ctx, input, p.id, null, null)));
    },
    { perms: ["imaging:order"] },
  ),

  /* --------------------------------------------------------------- reading */
  route(
    "get",
    "/patients/:patientId/imaging-orders",
    (ctx: Ctx) => {
      ctx.requireAny(...ORDER_READERS);
      const p = getPatient(ctx.params.patientId);
      const rows = db.imagingOrders
        .filter((o) => o.patient_id === p.id)
        .sort((a, b) => b.ordered_at.localeCompare(a.ordered_at) || b.number.localeCompare(a.number));
      auditCtx(ctx, { action: "imaging_order.listed", resource_type: "patient", resource_id: p.id, patient_id: p.id });
      return page(ctx, rows, (o) => shown(ctx, o));
    },
    {},
  ),

  route(
    "get",
    "/imaging-orders",
    (ctx: Ctx) => {
      ctx.requireAny(...WORKERS);
      const wanted = ctx.query.getAll("status");
      const bad = wanted.find((s) => !STATUSES.includes(s as ImagingItemStatus));
      if (bad) throw fail(422, `status must be one of ${STATUSES.join(", ")}`);
      const statuses = wanted.length ? wanted : OPEN;
      const modality = ctx.query.get("modality");
      if (modality && !MODALITIES.includes(modality as ImagingModality)) throw fail(422, `modality must be one of ${MODALITIES.join(", ")}`);
      const priority = ctx.query.get("priority");
      const rows = db.imagingOrders
        .filter(
          (o) =>
            o.items.some((i) => statuses.includes(i.status) && (!modality || byId(db.imagingExams, i.exam_id)?.modality === modality)) &&
            (!priority || o.priority === priority),
        )
        .sort(worklistOrder);
      auditCtx(ctx, { action: "imaging_order.worklist_viewed", resource_type: null, resource_id: null, details: { statuses: [...statuses].sort() } });
      return page(ctx, rows, (o) => imagingOrderView(o, "none"));
    },
    {},
  ),

  route(
    "get",
    "/imaging-orders/:orderId",
    (ctx: Ctx) => {
      ctx.requireAny(...ORDER_READERS);
      const o = getImagingOrder(ctx.params.orderId);
      auditCtx(ctx, { action: "imaging_order.viewed", resource_type: "imaging_order", resource_id: o.id, patient_id: o.patient_id });
      return shown(ctx, o);
    },
    {},
  ),

  route(
    "get",
    "/imaging-orders/:orderId/items/:itemId/reports",
    (ctx: Ctx): ImagingReportVersion[] => {
      ctx.requireAny(...REPORT_READERS);
      const o = getImagingOrder(ctx.params.orderId);
      const item = requireItem(o, ctx.params.itemId);
      auditCtx(ctx, { action: "imaging_report.viewed", resource_type: "imaging_order_item", resource_id: item.id, patient_id: o.patient_id });
      return imagingReportView(ctx.perms) === "latest" ? item.versions : item.versions.filter((x) => x.signature);
    },
    {},
  ),

  /* ---------------------------------------------------- billing, the exams */
  route(
    "post",
    "/imaging-orders/:orderId/invoice",
    (ctx: Ctx) => {
      const o = getImagingOrder(ctx.params.orderId);
      const v = new Validator(ctx.body);
      const discount = v.money("discount_amount");
      const reason = v.str("discount_reason", { min: 3, max: 500 });
      v.done();
      const current = o.invoice_id ? byId(db.invoices, o.invoice_id) : undefined;
      if (current && !current.void) throw badRequest("This order is already billed");
      const billable = o.items.filter((i) => i.status !== "cancelled");
      if (!billable.length) throw badRequest("Every exam on this order is cancelled: nothing to bill");
      const services = billable.map((i) => byId(db.services, getImagingExam(i.exam_id).service_id)!);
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
        action: "imaging_order.billed",
        resource_type: "imaging_order",
        resource_id: o.id,
        patient_id: o.patient_id,
        details: { invoice: inv.number, exams: billable.length },
      });
      return shown(ctx, o);
    },
    { perms: ["billing:collect"] },
  ),

  route(
    "post",
    "/imaging-orders/:orderId/perform",
    (ctx: Ctx) => {
      const o = getImagingOrder(ctx.params.orderId);
      const v = new Validator(ctx.body);
      const ids = v.uuids("item_ids", { required: true });
      if (ids && (ids.length < 1 || ids.length > 10)) {
        v.push(ids.length < 1 ? "too_short" : "too_long", ["item_ids"], ids.length < 1 ? "List should have at least 1 item after validation, not 0" : `List should have at most 10 items after validation, not ${ids.length}`, ids);
      } else if (ids && new Set(ids).size !== ids.length) v.push("value_error", ["item_ids"], "Value error, the same item is listed twice", ids);
      const checked = v.bool("pregnancy_checked") ?? false;
      v.done();
      const inv = o.invoice_id ? byId(db.invoices, o.invoice_id) : undefined;
      if (!inv || inv.void) throw badRequest(NOT_BILLED);
      const items = o.items.filter((i) => ids!.includes(i.id));
      const unknown = ids!.filter((id) => !items.some((i) => i.id === id)).sort();
      if (unknown.length) throw badRequest(`Unknown item id(s): ${unknown.join(", ")}`);
      const done = items.filter((i) => i.status !== "ordered").map((i) => getImagingExam(i.exam_id).code).sort();
      if (done.length) throw badRequest(`These exams aren't waiting to be done: ${done.join(", ")}`);
      const patient = getPatient(o.patient_id);
      const asked = items.filter((i) => needsPregnancyCheck(getImagingExam(i.exam_id), patient));
      if (asked.length && !checked) throw badRequest(ASK_ABOUT_PREGNANCY);
      const now = nowIso();
      for (const i of items) {
        i.status = "performed";
        i.performed_at = now;
        i.performed_by = ctx.actor;
        i.pregnancy_checked = asked.includes(i);
      }
      auditCtx(ctx, { action: "imaging_order.performed", resource_type: "imaging_order", resource_id: o.id, patient_id: o.patient_id, details: { items: items.map((i) => i.id) } });
      return shown(ctx, o);
    },
    { perms: ["imaging:perform"] },
  ),

  route(
    "post",
    "/imaging-orders/:orderId/items/:itemId/cancel",
    (ctx: Ctx) => {
      ctx.requireAny("imaging:order", "imaging:perform");
      const o = getImagingOrder(ctx.params.orderId);
      const v = new Validator(ctx.body);
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      v.done();
      const item = requireItem(o, ctx.params.itemId);
      if (item.status === "cancelled") throw badRequest("This exam is already cancelled");
      if (item.status !== "ordered" && item.status !== "performed") throw badRequest("Exams with a report can't be cancelled");
      const was = item.status;
      item.status = "cancelled";
      item.cancelled_at = nowIso();
      item.cancelled_by = ctx.actor;
      item.cancel_reason = reason!;
      auditCtx(ctx, { action: "imaging_order.item_cancelled", resource_type: "imaging_order", resource_id: o.id, patient_id: o.patient_id, details: { item: item.id, was } });
      return shown(ctx, o);
    },
    {},
  ),

  /* ---------------------------------------------------------------- reports */
  route(
    "post",
    "/imaging-orders/:orderId/items/:itemId/reports",
    (ctx: Ctx) => {
      ctx.requireAny(...WORKERS);
      const o = getImagingOrder(ctx.params.orderId);
      const v = new Validator(ctx.body);
      const findings = tidyLines(v, "findings", 3, 10000);
      const impression = tidyLines(v, "impression", 3, 3000);
      const based = v.int("based_on_version", { min: 0 }) ?? 0;
      const reason = v.str("change_reason", { min: 3, max: 500 });
      const urgentIn = v.bool("urgent_finding");
      v.done();
      const item = requireItem(o, ctx.params.itemId);
      if (item.status === "ordered") throw badRequest("Record the exam as done before writing its report");
      if (item.status === "cancelled") throw badRequest("This exam is cancelled");
      const current = item.versions.at(-1);
      let urgent = false;
      let kept: string | null = null;
      if (!current) {
        if (based !== 0) throw badRequest("There is no report to change yet: send based_on_version 0");
      } else {
        requireBasedOn(current.version, based, "report");
        const signed = latestSigned(item);
        if (signed && !reason) throw badRequest("Amending a signed report needs a change_reason");
        // Only a change to a signed report is an amendment; a draft's reason isn't kept.
        kept = signed ? reason! : null;
        urgent = current.urgent_finding;
      }
      if (urgentIn != null) urgent = urgentIn;
      const version: ImagingReportVersion = {
        version: (current?.version ?? 0) + 1,
        findings: findings!,
        impression: impression!,
        urgent_finding: urgent,
        change_reason: kept,
        recorded_by: ctx.actor,
        recorded_at: nowIso(),
        signature: null,
        acknowledgement: null,
      };
      item.versions.push(version);
      item.status = "reported";
      auditCtx(ctx, {
        action: "imaging_report.written",
        resource_type: "imaging_order_item",
        resource_id: item.id,
        patient_id: o.patient_id,
        details: { order: o.number, version: version.version },
      });
      return created(shown(ctx, o));
    },
    {},
  ),

  route(
    "post",
    "/imaging-orders/:orderId/items/:itemId/sign",
    (ctx: Ctx) => {
      const o = getImagingOrder(ctx.params.orderId);
      const v = new Validator(ctx.body);
      const version = v.int("version", { required: true, min: 1 });
      v.done();
      const doctorId = actingDoctorId(ctx.user.id);
      if (!doctorId) throw forbidden(ONLY_DOCTORS);
      const item = requireItem(o, ctx.params.itemId);
      if (item.status === "signed") throw badRequest("This report is already signed");
      const current = item.versions.at(-1);
      if (item.status !== "reported" || !current) throw badRequest("There is no report waiting for a signature");
      requireBasedOn(current.version, version!, "report");
      current.signature = { doctor: staffSummary(doctorId)!, signed_by: ctx.actor, signed_at: nowIso() };
      item.status = "signed";
      auditCtx(ctx, {
        action: "imaging_report.signed",
        resource_type: "imaging_order_item",
        resource_id: item.id,
        patient_id: o.patient_id,
        details: { order: o.number, version: current.version, urgent: current.urgent_finding },
      });
      return shown(ctx, o);
    },
    { perms: ["imaging:report"] },
  ),

  route(
    "post",
    "/imaging-orders/:orderId/items/:itemId/acknowledge",
    (ctx: Ctx) => {
      ctx.requireAny(...REPORT_READERS);
      const o = getImagingOrder(ctx.params.orderId);
      const v = new Validator(ctx.body);
      const version = v.int("version", { required: true, min: 1 });
      v.done();
      const item = requireItem(o, ctx.params.itemId);
      if (!o.doctor_id || actingDoctorId(ctx.user.id) !== o.doctor_id) {
        throw forbidden("Only the doctor who ordered this exam can acknowledge its report");
      }
      const signed = latestSigned(item);
      if (!signed) throw badRequest("This report isn't signed yet");
      requireBasedOn(signed.version, version!, "report");
      if (!signed.urgent_finding) throw badRequest("This report has no urgent finding");
      if (signed.acknowledgement) throw badRequest("This report is already acknowledged");
      signed.acknowledgement = { acknowledged_by: ctx.actor, acknowledged_at: nowIso() };
      auditCtx(ctx, {
        action: "imaging_report.acknowledged",
        resource_type: "imaging_order_item",
        resource_id: item.id,
        patient_id: o.patient_id,
        details: { order: o.number, version: signed.version },
      });
      return shown(ctx, o);
    },
    {},
  ),

  route(
    "get",
    "/imaging-reports/urgent",
    (ctx: Ctx) => {
      ctx.requireAny(...REPORT_READERS);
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
      const rows = db.imagingOrders
        .filter((o) => o.doctor_id === doctorId)
        .flatMap((o) => o.items.map((i) => urgentOf(o, i)))
        .filter((r): r is UrgentFinding => !!r && (all || !r.acknowledgement))
        .sort((a, b) => b.signature.signed_at.localeCompare(a.signature.signed_at));
      const patients = new Set(rows.map((r) => r.patient.id));
      for (const pid of patients.size ? patients : [null]) {
        auditCtx(ctx, { action: "imaging_report.urgent_listed", resource_type: "staff", resource_id: doctorId, patient_id: pid });
      }
      return page(ctx, rows, (r) => r);
    },
    {},
  ),

  route(
    "get",
    "/imaging-orders/:orderId/pdf",
    (ctx: Ctx) => {
      ctx.requireAny(...REPORT_READERS);
      const o = getImagingOrder(ctx.params.orderId);
      const p = getPatient(o.patient_id);
      auditCtx(ctx, { action: "imaging_order.printed", resource_type: "imaging_order", resource_id: o.id, patient_id: o.patient_id });
      const doctor = o.doctor_id ? staffSummary(o.doctor_id)?.full_name : null;
      const lines: PdfLine[] = [
        { text: config.hospitalName, size: 16, bold: true },
        { text: `Imaging report ${o.number}`, size: 12, gap: 6 },
        { text: `${p.full_name} (${p.patient_number}), ${p.sex}${p.date_of_birth ? `, born ${p.date_of_birth}` : ""}`, size: 10 },
        { text: `Ordered ${stamp(o.ordered_at)} by ${doctor ?? o.referred_by ?? "the front desk"}`, size: 9, rule: true },
      ];
      for (const item of o.items) {
        if (item.status === "cancelled") continue;
        const v = latestSigned(item);
        lines.push({ text: `${item.exam_name}${sideText(item.side)}`, bold: true, gap: 10 });
        if (!v || !v.signature) {
          lines.push({ text: "Report pending", size: 9 });
          continue;
        }
        if (v.change_reason) lines.push({ text: `Amended report (version ${v.version}): ${v.change_reason}`, size: 8 });
        lines.push({ text: "Findings", bold: true, size: 9, gap: 4 });
        for (const line of v.findings.split("\n")) lines.push({ text: line || " ", size: 9 });
        lines.push({ text: "Impression", bold: true, size: 9, gap: 4 });
        for (const line of v.impression.split("\n")) lines.push({ text: line || " ", size: 9 });
        const staff = byId(db.staff, v.signature.doctor.id);
        const creds = [staff?.doctor?.qualifications, staff?.doctor ? `Reg. ${staff.doctor.medical_registration_number}` : null].filter(Boolean).join(", ");
        lines.push({ text: `Signed by ${v.signature.doctor.full_name}${creds ? `, ${creds}` : ""} on ${stamp(v.signature.signed_at)}`, size: 8, gap: 4 });
      }
      lines.push({ text: `Printed ${today()}`, size: 8, gap: 14 });
      return pdfResponse(pdfDocument(`Imaging report ${o.number}`, lines), `${o.number}.pdf`);
    },
    {},
  ),
];
