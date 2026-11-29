/** Price list, invoices, payments, refunds, voids and balances (guide 3.9, 7.5). */
import type { PatientBalance, PaymentMethod, PaymentReceipt, RefundReceipt, ServiceCategory } from "@/api/types";
import {
  byId,
  createInvoice,
  CURRENCY,
  invoiceFigures,
  mustFind,
  paymentRefunded,
  recordPayment,
  recordRefund,
  type NewLine,
} from "../domain";
import { badRequest, conflict } from "../lib/errors";
import { created, page, route, type Ctx } from "../lib/http";
import { cents, MAX_MONEY_CENTS, money } from "../lib/money";
import { uuid } from "../lib/random";
import { dayOf, nowIso } from "../lib/time";
import { queryBool, queryDay, querySearch, Validator } from "../lib/validate";
import { db, type ServiceRow } from "../store";
import { invoiceView, paymentView, refundView, serviceView } from "../views";
import { auditCtx } from "./guards";
import { getPatient } from "./patients";

const CATEGORIES: readonly ServiceCategory[] = ["consultation", "laboratory", "imaging", "procedure", "bed", "other"];
const METHODS: readonly PaymentMethod[] = ["cash", "card", "mobile_banking", "bank_transfer", "other"];
const SERVICE_CODE = /^[A-Z0-9][A-Z0-9-]{1,29}$/;
const CATEGORY_ORDER = Object.fromEntries(CATEGORIES.map((c, i) => [c, i])) as Record<ServiceCategory, number>;

const getService = (id: string) => mustFind(db.services, id, "Service not found");
const getInvoice = (id: string) => mustFind(db.invoices, id, "Invoice not found");
const getPayment = (id: string) => mustFind(db.payments, id, "Payment not found");

function checkServiceRefs(doctorId: string | null | undefined, departmentId: string | null | undefined) {
  if (doctorId) {
    const d = byId(db.staff, doctorId);
    if (!d || d.staff_type !== "doctor") throw badRequest("Unknown doctor");
  }
  if (departmentId && !byId(db.departments, departmentId)) throw badRequest("Unknown department");
}

export const billingHandlers = [
  /* ---------------------------------------------------------- services */
  route(
    "get",
    "/services",
    (ctx: Ctx) => {
      const q = querySearch(ctx.query)?.toLowerCase();
      const category = ctx.query.get("category");
      const doctorId = ctx.query.get("doctor_id");
      const deptId = ctx.query.get("department_id");
      const all = queryBool(ctx.query, "include_inactive");
      const rows = db.services
        .filter((s) => all || s.is_active)
        .filter((s) => !q || s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q))
        .filter((s) => !category || s.category === category)
        .filter((s) => !doctorId || s.doctor_id === doctorId)
        .filter((s) => !deptId || s.department_id === deptId)
        .sort((a, b) => CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category] || a.name.localeCompare(b.name));
      return page(ctx, rows, serviceView);
    },
    { perms: ["services:read"] },
  ),

  route(
    "post",
    "/services",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const code = v.str("code", { required: true, upper: true, pattern: SERVICE_CODE });
      const name = v.str("name", { required: true, min: 2, max: 200 });
      const category = v.oneOf("category", CATEGORIES, { required: true });
      const price = v.money("price", { required: true });
      const description = v.str("description", { max: 500 });
      const doctorId = v.uuid("doctor_id");
      const deptId = v.uuid("department_id");
      v.done();
      if (db.services.some((s) => s.code === code)) throw conflict("A service with this code already exists");
      checkServiceRefs(doctorId, deptId);
      const s: ServiceRow = {
        id: uuid(),
        code: code!,
        name: name!,
        category: category!,
        price: money(cents(price!)),
        description: description ?? null,
        doctor_id: doctorId ?? null,
        department_id: deptId ?? null,
        is_active: true,
      };
      db.services.push(s);
      auditCtx(ctx, { action: "service.created", resource_type: "service", resource_id: s.id, details: { code: s.code, price: s.price } });
      return created(serviceView(s));
    },
    { perms: ["services:manage"] },
  ),

  route("get", "/services/:serviceId", (ctx: Ctx) => serviceView(getService(ctx.params.serviceId)), { perms: ["services:read"] }),

  route(
    "patch",
    "/services/:serviceId",
    (ctx: Ctx) => {
      const s = getService(ctx.params.serviceId);
      const v = new Validator(ctx.body);
      const code = v.str("code", { upper: true, pattern: SERVICE_CODE, notNull: true });
      const name = v.str("name", { min: 2, max: 200, notNull: true });
      const category = v.oneOf("category", CATEGORIES, { notNull: true });
      const price = v.money("price", { notNull: true });
      const description = v.str("description", { max: 500 });
      const doctorId = v.uuid("doctor_id");
      const deptId = v.uuid("department_id");
      const active = v.bool("is_active", { notNull: true });
      v.done();
      if (code && db.services.some((x) => x.id !== s.id && x.code === code)) throw conflict("A service with this code already exists");
      checkServiceRefs(doctorId, deptId);
      const before = s.price;
      if (code) s.code = code;
      if (name) s.name = name;
      if (category) s.category = category;
      if (price) s.price = money(cents(price));
      if (description !== undefined) s.description = description;
      if (doctorId !== undefined) s.doctor_id = doctorId;
      if (deptId !== undefined) s.department_id = deptId;
      if (typeof active === "boolean") s.is_active = active;
      auditCtx(ctx, {
        action: before !== s.price ? "service.price_changed" : "service.updated",
        resource_type: "service",
        resource_id: s.id,
        details: before !== s.price ? { from: before, to: s.price } : { fields: Object.keys(ctx.body) },
      });
      return serviceView(s);
    },
    { perms: ["services:manage"] },
  ),

  /* ---------------------------------------------------------- invoices */
  route(
    "get",
    "/invoices",
    (ctx: Ctx) => {
      const patientId = ctx.query.get("patient_id");
      const from = queryDay(ctx.query, "issued_from");
      const to = queryDay(ctx.query, "issued_to");
      const withVoid = queryBool(ctx.query, "include_void");
      const status = ctx.query.get("status");
      const source = ctx.query.get("source");
      const rows = db.invoices
        .filter((i) => !patientId || i.patient_id === patientId)
        .filter((i) => !from || dayOf(i.issued_at) >= from)
        .filter((i) => !to || dayOf(i.issued_at) <= to)
        .filter((i) => withVoid || status === "void" || !i.voided_at)
        .filter((i) => !status || invoiceFigures(i).status === status)
        .filter((i) => !source || i.source === source)
        .sort((a, b) => b.issued_at.localeCompare(a.issued_at) || b.number.localeCompare(a.number));
      return page(ctx, rows, (i) => invoiceView(i, false));
    },
    { perms: ["billing:read"] },
  ),

  route(
    "post",
    "/invoices",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const patientId = v.uuid("patient_id", { required: true });
      const appointmentId = v.uuid("appointment_id");
      const list = v.list("items", { required: true, min: 1, max: 50 }) ?? [];
      const wanted: { service_id: string; quantity: number }[] = [];
      list.forEach((raw, i) => {
        const iv = new Validator((raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>, ["body", "items", i], v.errors);
        const sid = iv.uuid("service_id", { required: true });
        const qty = iv.int("quantity", { min: 1, max: 1000 }) ?? 1;
        if (sid) wanted.push({ service_id: sid, quantity: qty });
      });
      const discount = v.money("discount_amount");
      const discountReason = v.str("discount_reason", { min: 3, max: 500 });
      v.done();

      const patient = byId(db.patients, patientId);
      if (!patient) throw badRequest("Unknown patient");
      if (appointmentId) {
        const a = byId(db.appointments, appointmentId);
        if (!a || a.patient_id !== patient.id) throw badRequest("That appointment isn't this patient's");
      }
      const discountCents = cents(discount ?? "0");
      if (discountCents > 0) {
        ctx.require("billing:discount");
        if (!discountReason) throw badRequest("A discount needs a reason");
      }
      const lines: NewLine[] = wanted.map((w) => {
        const s = byId(db.services, w.service_id);
        if (!s || !s.is_active) throw badRequest(`Unknown or inactive service: ${s?.name ?? w.service_id}`);
        return { service_id: s.id, medicine_id: null, description: s.name, quantity: w.quantity, unit_price: s.price, category: s.category };
      });
      const subtotal = lines.reduce((sum, l) => sum + cents(l.unit_price) * l.quantity, 0);
      if (discountCents > subtotal) throw badRequest("The discount can't be more than the subtotal");
      if (subtotal - discountCents > MAX_MONEY_CENTS) throw badRequest("The invoice total is too large");
      const inv = createInvoice({
        patient_id: patient.id,
        appointment_id: appointmentId ?? null,
        lines,
        discount_cents: discountCents,
        discount_reason: discountReason ?? null,
        issued_by: ctx.actor,
        at: Date.now(),
        source: "desk",
      });
      auditCtx(ctx, { action: "invoice.issued", resource_type: "invoice", resource_id: inv.id, patient_id: patient.id, details: { number: inv.number, total: inv.total } });
      return created(invoiceView(inv));
    },
    { perms: ["billing:collect"] },
  ),

  route("get", "/invoices/:invoiceId", (ctx: Ctx) => invoiceView(getInvoice(ctx.params.invoiceId)), { perms: ["billing:read"] }),

  route(
    "post",
    "/invoices/:invoiceId/payments",
    (ctx: Ctx): ReturnType<typeof created> => {
      const inv = getInvoice(ctx.params.invoiceId);
      const v = new Validator(ctx.body);
      const amount = v.money("amount", { required: true, positive: true });
      const method = v.oneOf("method", METHODS, { required: true });
      const reference = v.str("reference", { min: 1, max: 100 });
      v.done();
      const f = invoiceFigures(inv);
      if (f.status === "void") throw badRequest("This invoice is void");
      if (f.balance <= 0) throw badRequest("This invoice is already fully paid");
      const amountCents = cents(amount!);
      if (amountCents > f.balance) throw badRequest(`That's more than the ${money(f.balance)} still owed on this invoice`);
      const p = recordPayment(inv, amountCents, method!, reference ?? null, ctx.actor, Date.now());
      auditCtx(ctx, { action: "payment.received", resource_type: "payment", resource_id: p.id, patient_id: inv.patient_id, details: { amount: p.amount, receipt_number: p.receipt_number, invoice: inv.number } });
      const receipt: PaymentReceipt = {
        invoice_number: inv.number,
        invoice_total: inv.total,
        balance_after: money(invoiceFigures(inv).balance),
        currency: CURRENCY,
        payment: paymentView(p),
      };
      return created(receipt);
    },
    { perms: ["billing:collect"] },
  ),

  route(
    "post",
    "/invoices/:invoiceId/void",
    (ctx: Ctx) => {
      const inv = getInvoice(ctx.params.invoiceId);
      const v = new Validator(ctx.body);
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      v.done();
      if (inv.voided_at) throw badRequest("This invoice is already void");
      if (inv.source === "pharmacy") throw badRequest("This invoice bills dispensed medicines and can't be voided; refund it instead");
      if (invoiceFigures(inv).net > 0) throw badRequest("Refund the payments on this invoice before voiding it");
      inv.voided_at = nowIso();
      inv.void_reason = reason!;
      auditCtx(ctx, { action: "invoice.voided", resource_type: "invoice", resource_id: inv.id, patient_id: inv.patient_id, details: { number: inv.number } });
      return invoiceView(inv);
    },
    { perms: ["billing:refund"] },
  ),

  /* ---------------------------------------------------------- payments */
  route("get", "/payments/:paymentId", (ctx: Ctx) => paymentView(getPayment(ctx.params.paymentId)), { perms: ["billing:read"] }),

  route(
    "post",
    "/payments/:paymentId/refunds",
    (ctx: Ctx) => {
      const p = getPayment(ctx.params.paymentId);
      const v = new Validator(ctx.body);
      const amount = v.money("amount", { required: true, positive: true });
      const method = v.oneOf("method", METHODS, { required: true });
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      v.done();
      const inv = getInvoice(p.invoice_id);
      const refundable = cents(p.amount) - paymentRefunded(p);
      if (refundable <= 0) throw badRequest("This payment has already been refunded in full");
      if (cents(amount!) > refundable) throw badRequest(`That's more than the ${money(refundable)} that can still be refunded on this payment`);
      const r = recordRefund(p, cents(amount!), method!, reason!, ctx.actor, Date.now());
      auditCtx(ctx, { action: "refund.created", resource_type: "refund", resource_id: r.id, patient_id: inv.patient_id, details: { refund_number: r.refund_number, amount: r.amount } });
      const receipt: RefundReceipt = {
        invoice_number: inv.number,
        balance_after: money(invoiceFigures(inv).balance),
        currency: CURRENCY,
        payment_receipt_number: p.receipt_number,
        refund: refundView(r),
      };
      return created(receipt);
    },
    { perms: ["billing:refund"] },
  ),

  route(
    "get",
    "/patients/:patientId/balance",
    (ctx: Ctx): PatientBalance => {
      const p = getPatient(ctx.params.patientId);
      const open = db.invoices
        .filter((i) => i.patient_id === p.id && !i.voided_at)
        .map((i) => ({ i, f: invoiceFigures(i) }))
        .filter(({ f }) => f.balance > 0)
        .sort((a, b) => a.i.issued_at.localeCompare(b.i.issued_at));
      return {
        patient_id: p.id,
        currency: CURRENCY,
        outstanding: money(open.reduce((s, { f }) => s + f.balance, 0)),
        open_invoices: open.map(({ i, f }) => ({ id: i.id, number: i.number, total: i.total, balance: money(f.balance), issued_at: i.issued_at })),
      };
    },
    { perms: ["billing:read"] },
  ),
];
