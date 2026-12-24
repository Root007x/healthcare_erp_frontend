/**
 * Claims on insurers and companies (guide 3.9), as the backend's `payer_claim.py`: billing
 * part of an invoice to a payer, the payer's payments, what it won't pay, and money given
 * back to it. Nobody settles a claim they made or whose policy they last set.
 */
import type { AdjustmentKind, PaymentMethod } from "@/api/types";
import { byId, claimFigures, coveredBy, invoiceFigures, mustFind, nextNumber, policyShare } from "../domain";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { created, page, route, type Ctx } from "../lib/http";
import { cents, MAX_MONEY_CENTS, money } from "../lib/money";
import { uuid } from "../lib/random";
import { dayOf, nowIso } from "../lib/time";
import { queryBool, queryDay, Validator } from "../lib/validate";
import { db, type ClaimRow, type PayerPaymentRow } from "../store";
import { claimView, payerPaymentSummaryView, payerPaymentView } from "../views";
import { auditCtx } from "./guards";
import { getPayer, PAYER_INACTIVE } from "./payers";

const KINDS: readonly AdjustmentKind[] = ["back_to_patient", "written_off"];
const METHODS: readonly PaymentMethod[] = ["card", "mobile_banking", "bank_transfer", "other"];

const getClaim = (id: string) => mustFind(db.claims, id, "Claim not found");
const getPayment = (id: string) => mustFind(db.payerPayments, id, "Payer payment not found");
const invoiceOf = (c: ClaimRow) => byId(db.invoices, c.invoice_id)!;

function reasonOf(ctx: Ctx) {
  const v = new Validator(ctx.body);
  const reason = v.str("reason", { required: true, min: 3, max: 500 });
  v.done();
  return reason!;
}

function requireNotOwn(ctx: Ctx, claims: ClaimRow[]) {
  const own = claims.filter((c) => c.claimed_by.id === ctx.user.id || c.policy_set_by_id === ctx.user.id);
  if (own.length) {
    const numbers = own.map((c) => c.number).sort().join(", ");
    throw forbidden(`You made this claim or set the policy behind it, so someone else has to settle it (${numbers})`);
  }
}

function record(ctx: Ctx, action: string, c: ClaimRow, details: Record<string, unknown> = {}) {
  const inv = invoiceOf(c);
  auditCtx(ctx, {
    action,
    resource_type: "payer_claim",
    resource_id: c.id,
    patient_id: inv.patient_id,
    details: { number: c.number, invoice: inv.number, payer: c.payer_id, ...details },
  });
}

export const claimHandlers = [
  route(
    "post",
    "/invoices/:invoiceId/claims",
    (ctx: Ctx) => {
      const inv = mustFind(db.invoices, ctx.params.invoiceId, "Invoice not found");
      const v = new Validator(ctx.body);
      const policyId = v.uuid("policy_id", { required: true });
      const asked = v.money("amount", { positive: true });
      const approval = v.str("approval_reference", { min: 1, max: 100 });
      v.done();
      const policy = byId(db.policies, policyId);
      if (!policy || policy.patient_id !== inv.patient_id) throw badRequest("That policy isn't this patient's");
      if (!policy.is_active) throw badRequest("This policy is no longer active");
      if (!byId(db.payers, policy.payer_id)?.is_active) throw badRequest(PAYER_INACTIVE);
      const issued = dayOf(inv.issued_at);
      if ((policy.valid_from && issued < policy.valid_from) || (policy.valid_until && issued > policy.valid_until)) {
        throw badRequest("This policy didn't cover the day of the invoice");
      }
      if (inv.void) throw badRequest("This invoice is void");
      if (coveredBy(inv.id, policy.payer_id) > 0) throw badRequest("This payer already has a claim on this invoice");
      const owed = invoiceFigures(inv).balance;
      if (owed <= 0) throw badRequest("The patient owes nothing on this invoice");
      const share = policyShare(inv, policy.cover_percent);
      const amount = asked ? cents(asked) : Math.min(share, owed);
      if (amount > share) throw badRequest(`The policy covers ${policy.cover_percent}% of this bill, ${money(share)} at most`);
      if (amount > owed) throw badRequest(`That's more than the ${money(owed)} the patient still owes`);
      if (amount <= 0) throw badRequest("The policy's share of this bill comes to nothing");
      const c: ClaimRow = {
        id: uuid(),
        number: nextNumber("claim"),
        invoice_id: inv.id,
        payer_id: policy.payer_id,
        member_number: policy.member_number,
        cover_percent: policy.cover_percent,
        policy_set_by_id: policy.set_by?.id ?? null,
        approval_reference: approval ?? null,
        amount: money(amount),
        claimed_by: ctx.actor,
        claimed_at: nowIso(),
        adjustments: [],
        refunds: [],
      };
      db.claims.push(c);
      record(ctx, "claim.made", c, { amount: c.amount, cover_percent: c.cover_percent, policy_set_by_claimer: c.policy_set_by_id === ctx.user.id });
      return created(claimView(c));
    },
    { perms: ["claims:manage"] },
  ),

  route(
    "get",
    "/claims",
    (ctx: Ctx) => {
      const payerId = ctx.query.get("payer_id");
      const patientId = ctx.query.get("patient_id");
      const open = queryBool(ctx.query, "open_only");
      const selfApproved = queryBool(ctx.query, "self_approved_only");
      const from = queryDay(ctx.query, "claimed_from");
      const to = queryDay(ctx.query, "claimed_to");
      const rows = db.claims
        .filter((c) => !payerId || c.payer_id === payerId)
        .filter((c) => !patientId || invoiceOf(c).patient_id === patientId)
        .filter((c) => !open || claimFigures(c).outstanding > 0)
        .filter((c) => !selfApproved || c.policy_set_by_id === c.claimed_by.id)
        .filter((c) => (!from || dayOf(c.claimed_at) >= from) && (!to || dayOf(c.claimed_at) <= to))
        .sort((a, b) => b.claimed_at.localeCompare(a.claimed_at) || b.number.localeCompare(a.number));
      return page(ctx, rows, claimView);
    },
    { perms: ["payers:read"] },
  ),

  route("get", "/claims/:claimId", (ctx: Ctx) => claimView(getClaim(ctx.params.claimId)), { perms: ["payers:read"] }),

  route(
    "post",
    "/claims/:claimId/adjustments",
    (ctx: Ctx) => {
      const c = getClaim(ctx.params.claimId);
      const v = new Validator(ctx.body);
      const kind = v.oneOf("kind", KINDS, { required: true });
      const asked = v.money("amount", { positive: true });
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      v.done();
      if (kind === "written_off") {
        ctx.require("billing:discount");
        requireNotOwn(ctx, [c]);
      }
      const { outstanding } = claimFigures(c);
      if (outstanding <= 0) throw badRequest("The payer owes nothing more on this claim");
      const amount = asked ? cents(asked) : outstanding;
      if (amount > outstanding) throw badRequest(`Only ${money(outstanding)} of this claim is outstanding`);
      c.adjustments.push({ id: uuid(), kind: kind!, amount: money(amount), reason: reason!, recorded_by: ctx.actor, recorded_at: nowIso(), reversal: null });
      record(ctx, "claim.adjusted", c, { amount: money(amount), kind, alert: kind === "written_off" });
      return claimView(c);
    },
    { perms: ["claims:settle"] },
  ),

  route(
    "post",
    "/claims/:claimId/adjustments/:adjustmentId/reversal",
    (ctx: Ctx) => {
      const c = getClaim(ctx.params.claimId);
      const reason = reasonOf(ctx);
      const a = c.adjustments.find((x) => x.id === ctx.params.adjustmentId);
      if (!a) throw notFound("That adjustment isn't on this claim");
      if (a.kind !== "written_off") throw badRequest("Only a write-off can be taken back");
      if (a.reversal) throw badRequest("This write-off was already taken back");
      a.reversal = { reason, reversed_by: ctx.actor, reversed_at: nowIso() };
      record(ctx, "claim.write_off_reversed", c, { amount: a.amount, alert: true });
      return claimView(c);
    },
    { perms: ["claims:settle", "billing:discount"] },
  ),

  route(
    "post",
    "/claims/:claimId/refunds",
    (ctx: Ctx) => {
      const c = getClaim(ctx.params.claimId);
      const v = new Validator(ctx.body);
      const amount = v.money("amount", { required: true, positive: true });
      const kind = v.oneOf("kind", KINDS, { required: true });
      const method = v.oneOf("method", METHODS, { required: true });
      const reference = v.str("reference", { required: true, min: 1, max: 100 });
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      v.done();
      if (kind === "written_off") ctx.require("billing:discount");
      requireNotOwn(ctx, [c]);
      const same = c.refunds.find((r) => !r.reversal && r.reference.toLowerCase() === reference!.toLowerCase());
      if (same) throw conflict(`This reference is already recorded for this claim, on ${same.number}`);
      const { received } = claimFigures(c);
      if (cents(amount!) > received) throw badRequest(`The payer has only ${money(received)} in this claim`);
      const now = nowIso();
      const given = money(cents(amount!));
      const adjustmentId = uuid();
      c.adjustments.push({ id: adjustmentId, kind: kind!, amount: given, reason: reason!, recorded_by: ctx.actor, recorded_at: now, reversal: null });
      const number = nextNumber("payerRefund");
      c.refunds.push({ id: uuid(), number, amount: given, method: method!, reference: reference!, adjustment_id: adjustmentId, refunded_by: ctx.actor, refunded_at: now, reversal: null });
      record(ctx, "claim.refunded", c, { refund: number, amount: given, method, kind, alert: true });
      return created(claimView(c));
    },
    { perms: ["claims:settle", "billing:refund"] },
  ),

  route(
    "post",
    "/claims/:claimId/refunds/:refundId/reversal",
    (ctx: Ctx) => {
      const c = getClaim(ctx.params.claimId);
      const reason = reasonOf(ctx);
      requireNotOwn(ctx, [c]);
      const r = c.refunds.find((x) => x.id === ctx.params.refundId);
      if (!r) throw notFound("That refund isn't on this claim");
      if (r.reversal) throw badRequest("This refund is already reversed");
      const adjustment = c.adjustments.find((a) => a.id === r.adjustment_id)!;
      const reversal = { reason, reversed_by: ctx.actor, reversed_at: nowIso() };
      const f = claimFigures(c);
      if (adjustment.reversal) {
        // Its write-off was taken back, so the payer was asked for the money again.
        if (cents(r.amount) > f.outstanding) throw badRequest("The payer has paid this amount again since");
      } else {
        if (adjustment.kind === "back_to_patient") {
          const inv = invoiceOf(c);
          if (inv.void) throw badRequest("This invoice is void");
          if (coveredBy(inv.id, c.payer_id) - f.covered > 0) throw badRequest("This payer already has another claim on this invoice");
          if (cents(r.amount) > invoiceFigures(inv).balance) {
            throw badRequest("The patient no longer owes that much on the invoice, so the payer can't cover it again: refund the patient first");
          }
        }
        adjustment.reversal = { ...reversal };
      }
      r.reversal = reversal;
      record(ctx, "claim.refund_reversed", c, { refund: r.number, amount: r.amount, alert: true });
      return claimView(c);
    },
    { perms: ["claims:settle", "billing:refund"] },
  ),

  /* --------------------------------------------- the payers' payments */

  route(
    "post",
    "/payers/:payerId/payments",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const method = v.oneOf("method", METHODS, { required: true });
      const reference = v.str("reference", { required: true, min: 1, max: 100 });
      const list = v.list("claims", { required: true, min: 1, max: 500 }) ?? [];
      const wanted = new Map<string, number>();
      list.forEach((raw, i) => {
        const iv = new Validator((raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>, ["body", "claims", i], v.errors);
        const id = iv.uuid("claim_id", { required: true });
        const amount = iv.money("amount", { required: true, positive: true });
        if (id && wanted.has(id)) v.push("value_error", ["claims", i], "Value error, each claim may appear only once", id);
        if (id && amount) wanted.set(id, cents(amount));
      });
      v.done();
      const payer = getPayer(ctx.params.payerId);
      const unknown = [...wanted.keys()].filter((id) => !byId(db.claims, id));
      if (unknown.length) throw badRequest(`Unknown claim id(s): ${unknown.sort().join(", ")}`);
      const claims = [...wanted.keys()].map((id) => byId(db.claims, id)!).sort((a, b) => a.number.localeCompare(b.number));
      const strangers = claims.filter((c) => c.payer_id !== payer.id).map((c) => c.number);
      if (strangers.length) throw badRequest(`Not claims on this payer: ${strangers.join(", ")}`);
      requireNotOwn(ctx, claims);
      const total = [...wanted.values()].reduce((s, a) => s + a, 0);
      if (total > MAX_MONEY_CENTS) throw badRequest("The payment's total is too large");
      const same = db.payerPayments.find(
        (p) => p.payer_id === payer.id && !p.reversal && p.reference.toLowerCase() === reference!.toLowerCase(),
      );
      if (same) throw conflict(`This reference is already recorded for this payer, on ${same.number}`);
      for (const c of claims) {
        const { outstanding } = claimFigures(c);
        if (wanted.get(c.id)! > outstanding) throw badRequest(`Only ${money(outstanding)} is outstanding on claim ${c.number}`);
      }
      const p: PayerPaymentRow = {
        id: uuid(),
        number: nextNumber("payerPayment"),
        payer_id: payer.id,
        amount: money(total),
        method: method!,
        reference: reference!,
        received_by: ctx.actor,
        received_at: nowIso(),
        reversal: null,
        lines: claims.map((c) => ({ claim_id: c.id, amount: money(wanted.get(c.id)!) })),
      };
      db.payerPayments.push(p);
      auditCtx(ctx, {
        action: "payer_payment.received",
        resource_type: "payer_payment",
        resource_id: p.id,
        details: { number: p.number, payer: payer.id, amount: p.amount, method: p.method, claims: claims.length },
      });
      return created(payerPaymentView(p));
    },
    { perms: ["claims:settle"] },
  ),

  route(
    "get",
    "/payers/:payerId/payments",
    (ctx: Ctx) => {
      const payer = getPayer(ctx.params.payerId);
      const rows = db.payerPayments.filter((p) => p.payer_id === payer.id).sort((a, b) => b.received_at.localeCompare(a.received_at));
      return page(ctx, rows, payerPaymentSummaryView);
    },
    { perms: ["payers:read"] },
  ),

  route("get", "/payer-payments/:paymentId", (ctx: Ctx) => payerPaymentView(getPayment(ctx.params.paymentId)), { perms: ["payers:read"] }),

  route(
    "post",
    "/payer-payments/:paymentId/reversal",
    (ctx: Ctx) => {
      const p = getPayment(ctx.params.paymentId);
      const reason = reasonOf(ctx);
      if (p.reversal) throw badRequest("This payment is already reversed");
      const refunded = p.lines
        .map((l) => ({ l, c: getClaim(l.claim_id) }))
        .filter(({ l, c }) => cents(l.amount) > claimFigures(c).received)
        .map(({ c }) => c.number)
        .sort();
      if (refunded.length) throw badRequest(`Part of this payment was given back to the payer: ${refunded.join(", ")}`);
      p.reversal = { reason, reversed_by: ctx.actor, reversed_at: nowIso() };
      auditCtx(ctx, {
        action: "payer_payment.reversed",
        resource_type: "payer_payment",
        resource_id: p.id,
        details: { number: p.number, payer: p.payer_id, amount: p.amount, claims: p.lines.length, alert: true },
      });
      return payerPaymentView(p);
    },
    { perms: ["claims:settle"] },
  ),
];
