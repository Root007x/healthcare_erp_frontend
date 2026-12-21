/**
 * Supplier accounts (guide 3.10), as the backend's `supplier_account.py`: invoices as
 * the supplier billed them, payments never above the balance nor towards invoices the
 * payer recorded, cash through the payer's drawer, and stock sent back for credit.
 */
import type { PaymentMethod, SupplierReturnReason } from "@/api/types";
import {
  addMovement,
  byId,
  drawerForCash,
  drawerForCashOut,
  mustFind,
  nextNumber,
  returnedFromArrival,
  supplierAccount,
} from "../domain";
import { badRequest, conflict } from "../lib/errors";
import { created, route, type Ctx } from "../lib/http";
import { cents, money } from "../lib/money";
import { uuid } from "../lib/random";
import { nowIso, today } from "../lib/time";
import { Validator } from "../lib/validate";
import { db, type SupplierInvoiceRow, type SupplierPaymentRow, type SupplierReturnRow } from "../store";
import { supplierAccountView, supplierInvoiceView, supplierPaymentView, supplierReturnView } from "../views";
import { auditCtx } from "./guards";
import { getSupplier } from "./purchasing";

const PAYABLES_READERS = ["purchasing:bill", "purchasing:pay", "reports:financial"];
const RETURN_READERS = ["purchasing:order", "purchasing:approve", "pharmacy:read", ...PAYABLES_READERS];
const METHODS: readonly PaymentMethod[] = ["cash", "card", "mobile_banking", "bank_transfer", "other"];
const REASONS: readonly SupplierReturnReason[] = ["expired", "damaged", "wrong_item", "recalled", "other"];

const toMoney = (v: string) => money(Math.round(Number(v) * 100));

function reasonOf(ctx: Ctx) {
  const v = new Validator(ctx.body);
  const reason = v.str("reason", { required: true, min: 3, max: 500 });
  v.done();
  return reason!;
}

/** Where each delivery line came from: the delivery, its order's supplier, the batch. */
function arrival(deliveryLineId: string) {
  for (const d of db.deliveries) {
    const line = d.lines.find((l) => l.id === deliveryLineId);
    if (line) {
      const order = byId(db.purchaseOrders, d.order_id)!;
      return { delivery: d, line, supplierId: order.supplier_id, batch: byId(db.batches, line.batch_id)! };
    }
  }
  return null;
}

export const supplierAccountHandlers = [
  route("get", "/suppliers/:supplierId/account", (ctx: Ctx) => {
    ctx.requireAny(...PAYABLES_READERS);
    return supplierAccountView(getSupplier(ctx.params.supplierId).id);
  }),

  /* ---------------------------------------------------------- invoices */
  route(
    "post",
    "/suppliers/:supplierId/invoices",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const invoiceNumber = v.str("invoice_number", { required: true, min: 1, max: 50 });
      const invoiceDate = v.day("invoice_date", { required: true });
      const dueDate = v.day("due_date");
      const amount = v.money("amount", { required: true, positive: true });
      const deliveryIds = (v.list("delivery_ids", { max: 50 }) ?? []) as string[];
      const note = v.str("note", { max: 500 });
      if (new Set(deliveryIds).size < deliveryIds.length) v.push("value_error", ["delivery_ids"], "Value error, each delivery may appear only once", deliveryIds);
      if (invoiceDate && dueDate && dueDate < invoiceDate) v.rule("due_date can't be before invoice_date");
      v.done();
      const sup = getSupplier(ctx.params.supplierId);
      if (invoiceDate! > today()) throw badRequest("The invoice date can't be in the future");
      const existing = db.supplierInvoices.find(
        (i) => i.supplier_id === sup.id && !i.cancellation && i.invoice_number.toLowerCase() === invoiceNumber!.toLowerCase(),
      );
      if (existing) throw conflict(`Invoice ${invoiceNumber} from this supplier is already recorded (${existing.number})`);
      const found = deliveryIds.map((id) => byId(db.deliveries, id)).filter((d) => !!d);
      const unknown = deliveryIds.filter((id) => !found.some((d) => d.id === id));
      if (unknown.length) throw badRequest(`Unknown delivery id(s): ${unknown.sort().join(", ")}`);
      for (const d of found) {
        if (byId(db.purchaseOrders, d.order_id)!.supplier_id !== sup.id) throw badRequest(`Delivery ${d.number} isn't from this supplier`);
      }
      const already = found.filter((d) => db.supplierInvoices.some((i) => !i.cancellation && i.delivery_ids.includes(d.id)));
      if (already.length) throw badRequest(`Already on a live invoice: ${already.map((d) => d.number).sort().join(", ")}`);
      const inv: SupplierInvoiceRow = {
        id: uuid(),
        number: nextNumber("supplierInvoice"),
        supplier_id: sup.id,
        invoice_number: invoiceNumber!,
        invoice_date: invoiceDate!,
        due_date: dueDate ?? invoiceDate!,
        amount: toMoney(amount!),
        note: note ?? null,
        delivery_ids: found.map((d) => d.id),
        recorded_by: ctx.actor,
        recorded_at: nowIso(),
        cancellation: null,
      };
      db.supplierInvoices.push(inv);
      auditCtx(ctx, {
        action: "supplier_invoice.recorded",
        resource_type: "supplier_invoice",
        resource_id: inv.id,
        details: { number: inv.number, supplier_id: sup.id, amount: inv.amount, deliveries: found.length },
      });
      return created(supplierInvoiceView(inv));
    },
    { perms: ["purchasing:bill"] },
  ),

  route("get", "/supplier-invoices/:invoiceId", (ctx: Ctx) => {
    ctx.requireAny(...PAYABLES_READERS);
    return supplierInvoiceView(mustFind(db.supplierInvoices, ctx.params.invoiceId, "Supplier invoice not found"));
  }),

  route(
    "post",
    "/supplier-invoices/:invoiceId/cancel",
    (ctx: Ctx) => {
      const inv = mustFind(db.supplierInvoices, ctx.params.invoiceId, "Supplier invoice not found");
      const reason = reasonOf(ctx);
      if (inv.cancellation) throw badRequest("This invoice is already cancelled");
      const balanceAfter = supplierAccount(inv.supplier_id).balance - cents(inv.amount);
      inv.cancellation = { reason, cancelled_by: ctx.actor, cancelled_at: nowIso() };
      auditCtx(ctx, {
        action: "supplier_invoice.cancelled",
        resource_type: "supplier_invoice",
        resource_id: inv.id,
        details: { number: inv.number, supplier_id: inv.supplier_id, amount: inv.amount, balance_after: money(balanceAfter), alert: balanceAfter < 0 },
      });
      return supplierInvoiceView(inv);
    },
    { perms: ["purchasing:bill"] },
  ),

  /* ---------------------------------------------------------- payments */
  route(
    "post",
    "/suppliers/:supplierId/payments",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const amount = v.money("amount", { required: true, positive: true });
      const method = v.oneOf("method", METHODS, { required: true });
      const reference = v.str("reference", { min: 1, max: 100 });
      const note = v.str("note", { max: 500 });
      v.done();
      const sup = getSupplier(ctx.params.supplierId);
      const want = cents(amount!);
      const a = supplierAccount(sup.id);
      if (want > a.balance) throw badRequest(`This supplier is owed ${money(Math.max(a.balance, 0))}; a payment can't be more`);
      const settled = a.invoiced - a.balance;
      const notMine = a.live.filter((i) => i.recorded_by.id !== ctx.user.id).reduce((s, i) => s + cents(i.amount), 0);
      const payable = notMine - settled;
      if (want > payable) {
        throw badRequest(`You can pay at most ${money(Math.max(payable, 0))}: invoices you recorded need another payer`);
      }
      const shift = method === "cash" ? drawerForCashOut(ctx.user.id, want, "supplier payment") : null;
      const p: SupplierPaymentRow = {
        id: uuid(),
        number: nextNumber("supplierPayment"),
        supplier_id: sup.id,
        amount: money(want),
        method: method!,
        reference: reference ?? null,
        note: note ?? null,
        cash_shift_id: shift?.id ?? null,
        paid_by: ctx.actor,
        paid_at: nowIso(),
        reversal: null,
      };
      db.supplierPayments.push(p);
      auditCtx(ctx, {
        action: "supplier_payment.made",
        resource_type: "supplier_payment",
        resource_id: p.id,
        details: { number: p.number, supplier_id: sup.id, amount: p.amount, method: p.method },
      });
      return created(supplierPaymentView(p));
    },
    { perms: ["purchasing:pay"] },
  ),

  route("get", "/supplier-payments/:paymentId", (ctx: Ctx) => {
    ctx.requireAny(...PAYABLES_READERS);
    return supplierPaymentView(mustFind(db.supplierPayments, ctx.params.paymentId, "Supplier payment not found"));
  }),

  route(
    "post",
    "/supplier-payments/:paymentId/reversal",
    (ctx: Ctx) => {
      const p = mustFind(db.supplierPayments, ctx.params.paymentId, "Supplier payment not found");
      const reason = reasonOf(ctx);
      if (p.reversal) throw badRequest("This payment is already reversed");
      const shift = p.method === "cash" ? drawerForCash(ctx.user.id, cents(p.amount)) : null;
      p.reversal = { reason, reversed_by: ctx.actor, reversed_at: nowIso(), cash_shift_id: shift?.id ?? null };
      auditCtx(ctx, {
        action: "supplier_payment.reversed",
        resource_type: "supplier_payment",
        resource_id: p.id,
        details: { number: p.number, supplier_id: p.supplier_id, amount: p.amount, method: p.method, alert: true },
      });
      return supplierPaymentView(p);
    },
    { perms: ["purchasing:pay"] },
  ),

  /* ----------------------------------------------------------- returns */
  route(
    "post",
    "/suppliers/:supplierId/returns",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const reason = v.oneOf("reason", REASONS, { required: true });
      const note = v.str("note", { max: 500 });
      const list = v.list("lines", { required: true, min: 1, max: 100 }) ?? [];
      const wanted: { delivery_line_id: string; quantity: number; unit_credit: string | null }[] = [];
      list.forEach((raw, i) => {
        const iv = new Validator((raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>, ["body", "lines", i], v.errors);
        const id = iv.uuid("delivery_line_id", { required: true });
        const quantity = iv.int("quantity", { required: true, min: 1, max: 1_000_000 });
        const credit = iv.money("unit_credit");
        if (id && quantity) wanted.push({ delivery_line_id: id, quantity, unit_credit: credit ? toMoney(credit) : null });
      });
      if (new Set(wanted.map((w) => w.delivery_line_id)).size < wanted.length) {
        v.push("value_error", ["lines"], "Value error, each delivery line may appear only once", list);
      }
      v.done();
      const sup = getSupplier(ctx.params.supplierId);
      const unknown = wanted.filter((w) => !arrival(w.delivery_line_id)).map((w) => w.delivery_line_id);
      if (unknown.length) throw badRequest(`Unknown delivery line id(s): ${unknown.sort().join(", ")}`);

      const lines: SupplierReturnRow["lines"] = [];
      let overridden = 0;
      for (const w of wanted) {
        const a = arrival(w.delivery_line_id)!;
        const name = byId(db.medicines, a.batch.medicine_id)!.name;
        if (a.supplierId !== sup.id) throw badRequest(`That ${name} didn't come from this supplier`);
        const left = a.line.quantity - returnedFromArrival(a.line.id);
        if (w.quantity > left) throw badRequest(`Only ${left} of ${name} from delivery ${a.delivery.number} can still go back`);
        if (w.unit_credit !== null && w.unit_credit !== a.line.unit_cost) {
          overridden += 1;
          if (a.line.unit_cost === null || cents(w.unit_credit) > cents(a.line.unit_cost)) ctx.require("purchasing:bill");
        }
        const credit = w.unit_credit ?? a.line.unit_cost;
        if (credit === null) throw badRequest(`Give the credit per unit for ${name}: its cost on delivery ${a.delivery.number} is unknown`);
        lines.push({ delivery_line_id: w.delivery_line_id, quantity: w.quantity, unit_credit: credit });
      }
      for (const l of lines) {
        const { batch } = arrival(l.delivery_line_id)!;
        const name = byId(db.medicines, batch.medicine_id)!.name;
        if (batch.quantity_on_hand < l.quantity) throw badRequest(`Batch ${batch.batch_number} of ${name} doesn't hold ${l.quantity} units`);
      }
      const r: SupplierReturnRow = {
        id: uuid(),
        number: nextNumber("supplierReturn"),
        supplier_id: sup.id,
        reason: reason!,
        note: note ?? null,
        returned_by: ctx.actor,
        returned_at: nowIso(),
        lines,
      };
      const now = Date.now();
      for (const l of lines) addMovement(arrival(l.delivery_line_id)!.batch, "supplier_return", -l.quantity, null, r.number, ctx.actor, now);
      db.supplierReturns.push(r);
      const view = supplierReturnView(r);
      auditCtx(ctx, {
        action: "supplier_return.recorded",
        resource_type: "supplier_return",
        resource_id: r.id,
        details: { number: r.number, supplier_id: sup.id, reason: r.reason, lines: lines.length, units: lines.reduce((s, l) => s + l.quantity, 0), credit: view.credit, credit_overridden: overridden },
      });
      return created(view);
    },
    { perms: ["pharmacy:manage"] },
  ),

  route("get", "/supplier-returns/:returnId", (ctx: Ctx) => {
    ctx.requireAny(...RETURN_READERS);
    return supplierReturnView(mustFind(db.supplierReturns, ctx.params.returnId, "Supplier return not found"));
  }),
];
