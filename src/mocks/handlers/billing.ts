/** Price list, invoices, payments, refunds, voids and balances (guide 3.9, 7.5). */
import type {
  CreditKind,
  CreditNoteReceipt,
  PatientBalance,
  PaymentMethod,
  PaymentReceipt,
  RefundReceipt,
  ServiceCategory,
} from "@/api/types";
import {
  byId,
  createInvoice,
  creditedOnLine,
  CURRENCY,
  drawerForCash,
  drawerForCashOut,
  invoiceFigures,
  mustFind,
  nextNumber,
  paymentRefunded,
  recordPayment,
  recordRefund,
  sharePaidOut,
  UNDO_COVER,
  type NewLine,
} from "../domain";
import { badRequest, conflict, forbidden } from "../lib/errors";
import { created, page, route, type Ctx } from "../lib/http";
import { cents, MAX_MONEY_CENTS, money } from "../lib/money";
import { uuid } from "../lib/random";
import { dayOf, nowIso } from "../lib/time";
import { queryBool, queryDay, querySearch, Validator } from "../lib/validate";
import { db, type CreditNoteRow, type InvoiceRow, type PaymentRow, type ServiceRow } from "../store";
import { creditNoteListedView, creditNoteView, invoiceView, patientRef, paymentView, refundView, serviceView } from "../views";
import { auditCtx } from "./guards";
import { getPatient } from "./patients";

const CATEGORIES: readonly ServiceCategory[] = ["consultation", "laboratory", "imaging", "procedure", "bed", "other"];
const METHODS: readonly PaymentMethod[] = ["cash", "card", "mobile_banking", "bank_transfer", "other"];
const SERVICE_CODE = /^[A-Z0-9][A-Z0-9-]{1,29}$/;
const CATEGORY_ORDER = Object.fromEntries(CATEGORIES.map((c, i) => [c, i])) as Record<ServiceCategory, number>;

const CREDIT_KINDS: readonly CreditKind[] = ["correction", "discount", "written_off"];
const HANDLED_IT =
  "You issued this invoice, took a payment on it or claimed it from an insurer, so someone else has to lower it";

const getService = (id: string) => mustFind(db.services, id, "Service not found");
const getInvoice = (id: string) => mustFind(db.invoices, id, "Invoice not found");
const getPayment = (id: string) => mustFind(db.payments, id, "Payment not found");
const getCreditNote = (id: string) => mustFind(db.creditNotes, id, "Credit note not found");

/**
 * Backend `plan_give_back`: what the patient paid too much, split over the invoice's
 * payments newest first. Cash comes out of the actor's drawer only for cash payments;
 * other payments go back the way they were paid.
 */
/**
 * Money going back because a bill was lowered (backend `plan_give_back`): newest payment
 * first; cash only goes back for cash payments (others go back their own way). Checks
 * everything, including the drawer, before anything is written.
 */
export function planGiveBack(
  ctx: Ctx,
  inv: InvoiceRow,
  amountCents: number,
  method: PaymentMethod | null | undefined,
  because: "credit note" | "return" = "credit note",
) {
  if (amountCents <= 0) return { parts: [] as { p: PaymentRow; portion: number; by: PaymentMethod }[], drawer: null };
  ctx.require("billing:refund");
  if (!method) throw badRequest(`This ${because} gives back ${money(amountCents)}; say how (refund_method)`);
  const parts: { p: PaymentRow; portion: number; by: PaymentMethod }[] = [];
  let left = amountCents;
  const newestFirst = db.payments
    .filter((p) => p.invoice_id === inv.id)
    .sort((a, b) => b.received_at.localeCompare(a.received_at));
  for (const p of newestFirst) {
    if (left <= 0) break;
    const portion = Math.min(left, cents(p.amount) - paymentRefunded(p));
    if (portion <= 0) continue;
    parts.push({ p, portion, by: p.method === "deposit" || (method === "cash" && p.method !== "cash") ? p.method : method });
    left -= portion;
  }
  const cash = parts.filter((x) => x.by === "cash").reduce((s, x) => s + x.portion, 0);
  return { parts, drawer: cash > 0 ? drawerForCashOut(ctx.user.id, cash) : null };
}

/** Guide 8: 0 to 100, at most two decimals; returned as "12.50". */
function sharePercent(v: Validator, field: string): string | null | undefined {
  const raw = v.money(field);
  if (raw && cents(raw) > 10000) v.push("less_than_equal", [field], "Input should be less than or equal to 100", raw);
  return raw ? money(cents(raw)) : raw;
}

function checkServiceRefs(doctorId: string | null | undefined, departmentId: string | null | undefined) {
  if (doctorId) {
    const d = byId(db.staff, doctorId);
    if (!d || d.staff_type !== "doctor") throw badRequest("Unknown doctor");
  }
  if (departmentId && !byId(db.departments, departmentId)) throw badRequest("Unknown department");
}

/** What a receipt says the invoice stood at (backend `PaymentReceipt`, `RefundReceipt`). */
function receiptFigures(inv: InvoiceRow) {
  const f = invoiceFigures(inv);
  return {
    invoice_number: inv.number,
    invoice_total: inv.total,
    invoice_returned: money(f.returned),
    invoice_covered: money(f.covered),
    invoice_credited: money(f.credited),
  };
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
      const doctorId = v.uuid("doctor_id");
      const deptId = v.uuid("department_id");
      const share = sharePercent(v, "doctor_share_percent");
      if (share && !doctorId) v.rule("A doctor's share needs the service's doctor_id");
      v.done();
      if (db.services.some((s) => s.code === code)) throw conflict("A service with this code already exists");
      checkServiceRefs(doctorId, deptId);
      const s: ServiceRow = {
        id: uuid(),
        code: code!,
        name: name!,
        category: category!,
        price: money(cents(price!)),
        doctor_id: doctorId ?? null,
        department_id: deptId ?? null,
        doctor_share_percent: share ?? null,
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
      // Backend ServiceUpdate: name, category, price and is_active only. Anything else in
      // the body (code, doctor_id, department_id) is ignored, as FastAPI ignores it.
      const name = v.str("name", { min: 2, max: 200, notNull: true });
      const category = v.oneOf("category", CATEGORIES, { notNull: true });
      const price = v.money("price", { notNull: true });
      const active = v.bool("is_active", { notNull: true });
      const share = sharePercent(v, "doctor_share_percent");
      if (share && !s.doctor_id) v.rule("A doctor's share needs the service's doctor_id");
      v.done();
      const before = s.price;
      if (share !== undefined) s.doctor_share_percent = share;
      if (name) s.name = name;
      if (category) s.category = category;
      if (price) s.price = money(cents(price));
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
      const rows = db.invoices
        .filter((i) => !patientId || i.patient_id === patientId)
        .filter((i) => !from || dayOf(i.issued_at) >= from)
        .filter((i) => !to || dayOf(i.issued_at) <= to)
        .filter((i) => withVoid || status === "void" || !i.void)
        .filter((i) => !status || invoiceFigures(i).status === status)
        .sort((a, b) => b.issued_at.localeCompare(a.issued_at) || b.number.localeCompare(a.number));
      return page(ctx, rows, invoiceView);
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
      // Guide 3.9: cash goes into the cashier's own open shift.
      const drawer = method === "cash" ? drawerForCash(ctx.user.id, amountCents) : null;
      const p = recordPayment(inv, amountCents, method!, reference ?? null, ctx.actor, Date.now(), drawer?.id ?? null);
      auditCtx(ctx, { action: "payment.received", resource_type: "payment", resource_id: p.id, patient_id: inv.patient_id, details: { amount: p.amount, receipt_number: p.receipt_number, invoice: inv.number } });
      const receipt: PaymentReceipt = {
        ...receiptFigures(inv),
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
      if (inv.void) throw badRequest("This invoice is already void");
      if (inv.items.some((l) => l.medicine_id)) {
        throw badRequest(
          "This invoice bills medicines already dispensed and can't be voided; lower it with a credit note instead",
        );
      }
      if (inv.items.some((l) => sharePaidOut(l.id))) {
        throw badRequest("A doctor has been paid their share of this invoice, so it can't be voided; issue a credit note instead");
      }
      if (invoiceFigures(inv).covered > 0) {
        throw badRequest(`An insurer or company covers part of this invoice, so it can't be voided: ${UNDO_COVER}`);
      }
      if (invoiceFigures(inv).net !== 0) throw badRequest("Refund the payments on this invoice before voiding it");
      inv.void = { reason: reason!, voided_by: ctx.actor, voided_at: nowIso() };
      auditCtx(ctx, { action: "invoice.voided", resource_type: "invoice", resource_id: inv.id, patient_id: inv.patient_id, details: { number: inv.number } });
      return invoiceView(inv);
    },
    { perms: ["billing:refund"] },
  ),

  /* ------------------------------------------------------ credit notes */

  route(
    "post",
    "/invoices/:invoiceId/credit-notes",
    (ctx: Ctx) => {
      const inv = getInvoice(ctx.params.invoiceId);
      const v = new Validator(ctx.body);
      const kind = v.oneOf("kind", CREDIT_KINDS, { required: true });
      const amount = v.money("amount", { positive: true });
      const itemId = v.uuid("invoice_item_id");
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      const refundMethod = v.oneOf("refund_method", METHODS);
      v.done();
      if (inv.void) throw badRequest("This invoice is void");
      const handled =
        inv.issued_by.id === ctx.user.id ||
        db.payments.some((p) => p.invoice_id === inv.id && p.received_by.id === ctx.user.id) ||
        db.claims.some((c) => c.invoice_id === inv.id && (c.claimed_by.id === ctx.user.id || c.policy_set_by_id === ctx.user.id));
      if (handled) throw forbidden(HANDLED_IT);
      const f = invoiceFigures(inv);
      if (kind === "correction" && f.covered > 0) {
        throw badRequest(`An insurer or company has a claim on this invoice: ${UNDO_COVER}, then correct it`);
      }
      const bill = cents(inv.total) - f.returned - f.credited - f.covered;
      const owed = bill - f.net;
      if (bill <= 0) {
        throw badRequest(
          f.covered > 0 ? `An insurer or company covers the rest of this invoice: ${UNDO_COVER}` : "Nothing on this invoice is left to credit",
        );
      }
      let most = bill;
      const line = itemId ? inv.items.find((l) => l.id === itemId) : null;
      if (itemId && !line) throw badRequest("That line isn't on this invoice");
      if (line) {
        const subtotal = cents(inv.subtotal);
        const value = subtotal > 0 ? Math.round((cents(line.amount) * cents(inv.total)) / subtotal) : 0;
        most = Math.min(most, value - creditedOnLine(line.id));
        if (most <= 0) throw badRequest("Nothing on this line is left to credit");
      }
      if (kind === "written_off") {
        most = Math.min(most, owed);
        if (most <= 0) throw badRequest("The patient owes nothing on this invoice to write off");
      }
      const amountCents = amount ? cents(amount) : most;
      if (amountCents > most) throw badRequest(`At most ${money(most)} can be credited here`);
      const plan = planGiveBack(ctx, inv, Math.max(0, amountCents - owed), refundMethod);

      const note: CreditNoteRow = {
        id: uuid(),
        number: nextNumber("creditNote"),
        invoice_id: inv.id,
        invoice_item_id: line?.id ?? null,
        kind: kind!,
        amount: money(amountCents),
        reason: reason!,
        issued_by: ctx.actor,
        issued_at: nowIso(),
        cancellation: null,
        patient_id: inv.patient_id,
      };
      db.creditNotes.push(note);
      for (const part of plan.parts) {
        const cashShift = part.by === "cash" ? (plan.drawer?.id ?? null) : null;
        recordRefund(part.p, part.portion, part.by, reason!, ctx.actor, Date.now(), cashShift, note.id);
      }
      auditCtx(ctx, {
        action: "credit_note.issued",
        resource_type: "credit_note",
        resource_id: note.id,
        patient_id: inv.patient_id,
        details: { number: note.number, invoice: inv.number, kind: note.kind, amount: note.amount, alert: true },
      });
      const receipt: CreditNoteReceipt = {
        ...receiptFigures(inv),
        balance_after: money(Math.max(0, owed - amountCents)),
        currency: CURRENCY,
        credit_note: creditNoteView(note),
      };
      return created(receipt);
    },
    { perms: ["billing:discount"] },
  ),

  route(
    "get",
    "/credit-notes",
    (ctx: Ctx) => {
      const patientId = ctx.query.get("patient_id");
      const kind = ctx.query.get("kind");
      const from = queryDay(ctx.query, "issued_from");
      const to = queryDay(ctx.query, "issued_to");
      const withCancelled = queryBool(ctx.query, "include_cancelled");
      const rows = db.creditNotes
        .filter((n) => !patientId || n.patient_id === patientId)
        .filter((n) => !kind || n.kind === kind)
        .filter((n) => withCancelled || !n.cancellation)
        .filter((n) => (!from || dayOf(n.issued_at) >= from) && (!to || dayOf(n.issued_at) <= to))
        .sort((a, b) => b.issued_at.localeCompare(a.issued_at));
      return page(ctx, rows, creditNoteListedView);
    },
    { perms: ["billing:read"] },
  ),

  route(
    "get",
    "/credit-notes/:creditNoteId",
    (ctx: Ctx) => creditNoteListedView(getCreditNote(ctx.params.creditNoteId)),
    { perms: ["billing:read"] },
  ),

  route(
    "post",
    "/credit-notes/:creditNoteId/cancellation",
    (ctx: Ctx) => {
      const note = getCreditNote(ctx.params.creditNoteId);
      const v = new Validator(ctx.body);
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      v.done();
      if (getInvoice(note.invoice_id).void) throw badRequest("This invoice is void");
      if (note.cancellation) throw badRequest("This credit note is already cancelled");
      note.cancellation = { reason: reason!, cancelled_by: ctx.actor, cancelled_at: nowIso() };
      auditCtx(ctx, {
        action: "credit_note.cancelled",
        resource_type: "credit_note",
        resource_id: note.id,
        patient_id: note.patient_id,
        details: { number: note.number, amount: note.amount, alert: true },
      });
      return creditNoteListedView(note);
    },
    { perms: ["billing:discount"] },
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
      const wanted = v.oneOf("method", [...METHODS, "deposit"] as const, { required: true });
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      v.done();
      // Money that came out of a stay's deposit always goes back to it (guide 3.15).
      const method: PaymentMethod = p.method === "deposit" ? "deposit" : wanted!;
      const inv = getInvoice(p.invoice_id);
      const refundable = cents(p.amount) - paymentRefunded(p);
      if (refundable <= 0) throw badRequest("This payment has already been refunded in full");
      if (cents(amount!) > refundable) throw badRequest(`That's more than the ${money(refundable)} that can still be refunded on this payment`);
      if (method === "deposit" && p.method !== "deposit") throw badRequest("A refund to the deposit is only for a payment made from it");
      // Cash comes out of the refunder's own open shift, whoever took the payment.
      const drawer = method === "cash" ? drawerForCashOut(ctx.user.id, cents(amount!)) : null;
      const r = recordRefund(p, cents(amount!), method, reason!, ctx.actor, Date.now(), drawer?.id ?? null);
      auditCtx(ctx, { action: "refund.created", resource_type: "refund", resource_id: r.id, patient_id: inv.patient_id, details: { number: r.number, amount: r.amount } });
      const receipt: RefundReceipt = {
        ...receiptFigures(inv),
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
        .filter((i) => i.patient_id === p.id && !i.void)
        .map((i) => ({ i, f: invoiceFigures(i) }))
        .filter(({ f }) => f.balance > 0)
        .sort((a, b) => a.i.issued_at.localeCompare(b.i.issued_at));
      return {
        patient: patientRef(p.id),
        currency: CURRENCY,
        outstanding: money(open.reduce((s, { f }) => s + f.balance, 0)),
        open_invoices: open.map(({ i, f }) => ({
          id: i.id,
          number: i.number,
          total: i.total,
          returned: money(f.returned),
          covered: money(f.covered),
          credited: money(f.credited),
          balance: money(f.balance),
          issued_at: i.issued_at,
        })),
      };
    },
    { perms: ["billing:read"] },
  ),
];
