/**
 * A stay's account and deposits (guide 3.15), as the backend's `deposit.py`: money taken
 * while the patient is in, used on the stay's invoices (settling) and what is left given
 * back after discharge. Cash moves through the actor's own open shift.
 */
import { config } from "@/config";
import type { AdmissionAccount, Deposit, DepositRefund, PaymentMethod } from "@/api/types";
import { drawerForCash, drawerForCashOut, invoiceFigures, nextNumber, recordPayment, stayMoney } from "../domain";
import { badRequest } from "../lib/errors";
import { created, route, type Ctx } from "../lib/http";
import { cents, money } from "../lib/money";
import { pdfDocument, pdfResponse, type PdfLine } from "../lib/pdf";
import { uuid } from "../lib/random";
import { dayOf, nowIso } from "../lib/time";
import { Validator } from "../lib/validate";
import type { AdmissionRow } from "../store";
import { admissionView, bedDayLines, getAdmission, requireAdmitted } from "./admissions";
import { auditCtx } from "./guards";

const METHODS: readonly PaymentMethod[] = ["cash", "card", "mobile_banking", "bank_transfer", "other", "deposit"];

/** Any way money is handed over; `deposit` only settles. */
function handedMethod(v: Validator): PaymentMethod | null | undefined {
  const m = v.oneOf("method", METHODS, { required: true });
  if (m === "deposit") v.push("value_error", ["method"], "Value error, deposit is only used by settling an admission", m);
  return m;
}

function accountView(a: AdmissionRow): AdmissionAccount {
  const m = stayMoney(a);
  const beds =
    a.status === "admitted" ? bedDayLines(a, nowIso()).reduce((s, l) => s + cents(l.unit_price) * l.quantity, 0) : null;
  return {
    admission: admissionView(a),
    invoices: m.invoices.map((i) => ({
      id: i.id,
      number: i.number,
      issued_at: i.issued_at,
      total: i.total,
      balance: money(i.void ? 0 : Math.max(0, invoiceFigures(i).balance)),
      is_void: !!i.void,
    })),
    deposits: a.deposits,
    deposit_refunds: a.deposit_refunds,
    billed: money(m.billed),
    covered: money(m.covered),
    credited: money(m.credited),
    due: money(m.due),
    deposited: money(m.deposited),
    deposit_used: money(m.used),
    deposit_refunded: money(m.refunded),
    deposit_balance: money(m.balance),
    bed_charges_so_far: beds === null ? null : money(beds),
    position: money(m.balance - m.due - (beds ?? 0)),
  };
}

export const depositHandlers = [
  route("get", "/admissions/:admissionId/account", (ctx: Ctx) => accountView(getAdmission(ctx)), { perms: ["billing:read"] }),

  route(
    "get",
    "/admissions/:admissionId/account/pdf",
    (ctx: Ctx) => {
      const row = getAdmission(ctx);
      const acc = accountView(row);
      const a = acc.admission;
      const title = a.status === "discharged" ? "Final bill" : a.status === "admitted" ? "Interim bill" : "Stay bill";
      const position = cents(acc.position);
      const lines: PdfLine[] = [
        { text: config.hospitalName, size: 16, bold: true, rule: true },
        { text: title, size: 13, bold: true, gap: 10 },
        { text: `${a.patient.full_name} (${a.patient.patient_number})`, gap: 6 },
        { text: `${a.number}, admitted ${dayOf(a.admitted_at)}${a.discharged_at ? `, discharged ${dayOf(a.discharged_at)}` : ""}, under ${a.doctor.full_name}`, rule: true },
        { text: "Beds", bold: true, gap: 8 },
        ...a.stays.map((s) => ({ text: `${s.bed.ward.name}, ${s.bed.label}: ${dayOf(s.started_at)} to ${s.ended_at ? dayOf(s.ended_at) : "still here"}` })),
        { text: "Charges", bold: true, gap: 8 },
        ...stayMoney(row).invoices.filter((i) => !i.void).flatMap((i): PdfLine[] => [
          { text: `Invoice ${i.number}, ${dayOf(i.issued_at)}`, right: i.total },
          ...i.items.map((l) => ({ text: `   ${l.quantity} x ${l.description}`, right: l.amount })),
        ]),
        { text: "Deposits", bold: true, gap: 8 },
        ...acc.deposits.map((d) => ({ text: `${d.number}, ${dayOf(d.received_at)}`, right: d.amount })),
        ...acc.deposit_refunds.map((d) => ({ text: `${d.number}, ${dayOf(d.refunded_at)}, refund`, right: `-${d.amount}` })),
        { text: "Total billed", right: acc.billed, gap: 10 },
        { text: "Still due on the bills", right: acc.due },
        { text: "Deposit held", right: acc.deposit_balance },
        ...(acc.bed_charges_so_far ? [{ text: "Bed charges so far (estimate)", right: acc.bed_charges_so_far }] : []),
        {
          text: `${position < 0 ? "To pay" : position > 0 ? "To return to the patient" : "Settled"} (${config.currency})`,
          right: money(Math.abs(position)),
          bold: true,
          gap: 4,
        },
      ];
      return pdfResponse(pdfDocument(`Bill ${a.number}`, lines), `${a.number}-bill.pdf`);
    },
    { perms: ["billing:read"] },
  ),

  route(
    "post",
    "/admissions/:admissionId/deposits",
    (ctx: Ctx) => {
      const a = getAdmission(ctx);
      const v = new Validator(ctx.body);
      const amount = v.money("amount", { required: true, positive: true });
      const method = handedMethod(v);
      const reference = v.str("reference", { min: 1, max: 100 });
      v.done();
      requireAdmitted(a);
      const n = cents(amount!);
      const drawer = method === "cash" ? drawerForCash(ctx.user.id, n) : null;
      const d: Deposit = {
        id: uuid(),
        number: nextNumber("deposit"),
        amount: money(n),
        method: method!,
        reference: reference ?? null,
        cash_shift_id: drawer?.id ?? null,
        received_by: ctx.actor,
        received_at: nowIso(),
      };
      a.deposits.push(d);
      auditCtx(ctx, { action: "deposit.received", resource_type: "admission_deposit", resource_id: d.id, patient_id: a.patient_id, details: { number: d.number, admission: a.number, amount: d.amount, method: d.method } });
      return created(d);
    },
    { perms: ["billing:collect"] },
  ),

  route(
    "post",
    "/admissions/:admissionId/settle",
    (ctx: Ctx) => {
      const a = getAdmission(ctx);
      const m = stayMoney(a);
      if (m.balance <= 0) throw badRequest("There is no deposit left to use");
      if (m.open.length === 0) throw badRequest("Nothing is owed on this admission");
      let held = m.balance;
      let paid = 0;
      let count = 0;
      for (const { i, f } of m.open) {
        if (held <= 0) break;
        const part = Math.min(held, f.balance);
        const p = recordPayment(i, part, "deposit", a.number, ctx.actor, Date.now());
        auditCtx(ctx, { action: "payment.received", resource_type: "payment", resource_id: p.id, patient_id: a.patient_id, details: { receipt: p.receipt_number, invoice: i.number, amount: p.amount, method: p.method } });
        held -= part;
        paid += part;
        count += 1;
      }
      auditCtx(ctx, { action: "admission.settled", resource_type: "admission", resource_id: a.id, patient_id: a.patient_id, details: { number: a.number, amount: money(paid), invoices: count } });
      return accountView(a);
    },
    { perms: ["billing:collect"] },
  ),

  route(
    "post",
    "/admissions/:admissionId/deposit-refunds",
    (ctx: Ctx) => {
      const a = getAdmission(ctx);
      const v = new Validator(ctx.body);
      const amount = v.money("amount", { required: true, positive: true });
      const method = handedMethod(v);
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      v.done();
      if (a.status === "admitted") throw badRequest("The deposit is refunded after discharge");
      const m = stayMoney(a);
      const free = Math.max(0, m.balance - m.due);
      const n = cents(amount!);
      if (n > free) throw badRequest(`Only ${money(free)} of the deposit can be refunded`);
      const drawer = method === "cash" ? drawerForCashOut(ctx.user.id, n) : null;
      const r: DepositRefund = {
        id: uuid(),
        number: nextNumber("depositRefund"),
        amount: money(n),
        method: method!,
        reason: reason!,
        cash_shift_id: drawer?.id ?? null,
        refunded_by: ctx.actor,
        refunded_at: nowIso(),
      };
      a.deposit_refunds.push(r);
      auditCtx(ctx, { action: "deposit.refunded", resource_type: "deposit_refund", resource_id: r.id, patient_id: a.patient_id, details: { number: r.number, admission: a.number, amount: r.amount, method: r.method } });
      return created(r);
    },
    { perms: ["billing:refund"] },
  ),
];
