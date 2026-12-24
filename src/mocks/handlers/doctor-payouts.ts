/**
 * Doctors' fee shares and payouts (guide 3.9), as the backend's `doctor_payout.py`: a
 * payout always pays every share earned until now, never to the payer's own account, and
 * cash leaves the payer's drawer.
 */
import type { PaymentMethod } from "@/api/types";
import { byId, doctorShares, drawerForCashOut, linkedStaff, mustFind, nextNumber } from "../domain";
import { badRequest, forbidden, notFound } from "../lib/errors";
import { created, page, route, type Ctx } from "../lib/http";
import { money } from "../lib/money";
import { uuid } from "../lib/random";
import { nowIso } from "../lib/time";
import { Validator } from "../lib/validate";
import { db, type DoctorPayoutRow } from "../store";
import { earningsView, payoutSummaryView, payoutView } from "../views";
import { auditCtx, requireDoctorOr } from "./guards";

const METHODS: readonly PaymentMethod[] = ["cash", "card", "mobile_banking", "bank_transfer", "other"];

/** Deactivated doctors too: they can still be paid what they earned. */
function getDoctorStaff(id: string) {
  const s = byId(db.staff, id);
  if (!s) throw notFound("Staff member not found");
  if (s.staff_type !== "doctor") throw notFound("This staff member is not a doctor");
  return s;
}

/** A payout, for those who read payouts and the doctor it was paid to. */
export function readablePayout(ctx: Ctx, id: string): DoctorPayoutRow {
  const p = mustFind(db.doctorPayouts, id, "Payout not found");
  requireDoctorOr(ctx, p.doctor_id, "payouts:read");
  return p;
}

export const doctorPayoutHandlers = [
  route("get", "/doctors/:doctorId/earnings", (ctx: Ctx) => {
    requireDoctorOr(ctx, ctx.params.doctorId, "payouts:read");
    return earningsView(getDoctorStaff(ctx.params.doctorId).id);
  }),

  route("get", "/doctors/:doctorId/payouts", (ctx: Ctx) => {
    requireDoctorOr(ctx, ctx.params.doctorId, "payouts:read");
    const doctor = getDoctorStaff(ctx.params.doctorId);
    const rows = db.doctorPayouts.filter((p) => p.doctor_id === doctor.id).sort((a, b) => b.paid_at.localeCompare(a.paid_at));
    return page(ctx, rows, payoutSummaryView);
  }),

  route(
    "post",
    "/doctors/:doctorId/payouts",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const method = v.oneOf("method", METHODS, { required: true });
      const reference = v.str("reference", { min: 1, max: 100 });
      const note = v.str("note", { min: 1, max: 500 });
      v.done();
      const doctor = getDoctorStaff(ctx.params.doctorId);
      if (linkedStaff(ctx.user.id)?.id === doctor.id) throw forbidden("You can't pay yourself");
      const { earned, total } = doctorShares(doctor.id);
      if (total <= 0) throw badRequest("Nothing is owed to this doctor yet");
      const shift = method === "cash" ? drawerForCashOut(ctx.user.id, total, "payout") : null;
      const p: DoctorPayoutRow = {
        id: uuid(),
        number: nextNumber("payout"),
        doctor_id: doctor.id,
        amount: money(total),
        method: method!,
        reference: reference ?? null,
        note: note ?? null,
        cash_shift_id: shift?.id ?? null,
        paid_by: ctx.actor,
        paid_at: nowIso(),
        lines: earned.map((e) => ({ invoice_item_id: e.line.id, share: money(e.share) })),
      };
      db.doctorPayouts.push(p);
      auditCtx(ctx, {
        action: "doctor_payout.made",
        resource_type: "doctor_payout",
        resource_id: p.id,
        details: { number: p.number, doctor_id: doctor.id, amount: p.amount, method: p.method, lines: p.lines.length },
      });
      return created(payoutView(p));
    },
    { perms: ["payouts:manage"] },
  ),

  route("get", "/doctor-payouts/:payoutId", (ctx: Ctx) => payoutView(readablePayout(ctx, ctx.params.payoutId))),
];
