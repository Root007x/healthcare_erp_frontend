/**
 * Cashiers' cash shifts (guide 3.9): one drawer per person, opened with the float
 * counted, closed with the count. Cash payments and refunds land in the open shift
 * (`drawerForCash`, `drawerForCashOut` in domain.ts).
 */
import { openShiftOf, nextNumber, shiftExpected } from "../domain";
import { badRequest, conflict, notFound } from "../lib/errors";
import { created, page, route, type Ctx } from "../lib/http";
import { cents, MAX_MONEY_CENTS, money } from "../lib/money";
import { uuid } from "../lib/random";
import { dayOf, nowIso } from "../lib/time";
import { queryDay, Validator } from "../lib/validate";
import { db, type CashShiftRow } from "../store";
import { cashShiftDetailView, cashShiftView } from "../views";
import { auditCtx } from "./guards";

const NO_OPEN_SHIFT = "You have no open cash shift";
const SHIFT_NOT_FOUND = "Cash shift not found";
const HANDLERS = ["billing:collect", "billing:refund"] as const;

/** One's own shift, or anyone's with `cash_shifts:manage`; else 404. */
function getShift(ctx: Ctx, id: string): CashShiftRow {
  const shift = db.cashShifts.find((s) => s.id === id);
  if (!shift || !(shift.cashier.id === ctx.user.id || ctx.can("cash_shifts:manage"))) throw notFound(SHIFT_NOT_FOUND);
  return shift;
}

export const cashShiftHandlers = [
  route("post", "/cash-shifts", (ctx: Ctx) => {
    // Managers who handle no cash have no drawer.
    ctx.requireAny(...HANDLERS);
    const v = new Validator(ctx.body);
    const opening = v.money("opening_float", { required: true });
    v.done();
    const already = openShiftOf(ctx.user.id);
    if (already) throw conflict(`You already have an open cash shift (${already.number})`);
    const shift: CashShiftRow = {
      id: uuid(),
      number: nextNumber("shift"),
      cashier: ctx.actor,
      opening_float: money(cents(opening!)),
      opened_at: nowIso(),
      closing: null,
    };
    db.cashShifts.push(shift);
    auditCtx(ctx, { action: "cash_shift.opened", resource_type: "cash_shift", resource_id: shift.id, details: { number: shift.number, opening_float: shift.opening_float } });
    return created(cashShiftView(shift));
  }),

  route(
    "get",
    "/cash-shifts",
    (ctx: Ctx) => {
      const cashier = ctx.query.get("cashier_id");
      const open = ctx.query.get("open");
      const from = queryDay(ctx.query, "date_from");
      const to = queryDay(ctx.query, "date_to");
      const rows = db.cashShifts
        .filter((s) => !cashier || s.cashier.id === cashier)
        .filter((s) => (open === "true" ? !s.closing : open === "false" ? !!s.closing : true))
        .filter((s) => (!from || dayOf(s.opened_at) >= from) && (!to || dayOf(s.opened_at) <= to))
        .sort((a, b) => b.opened_at.localeCompare(a.opened_at));
      return page(ctx, rows, cashShiftView);
    },
    { perms: ["cash_shifts:manage"] },
  ),

  route("get", "/cash-shifts/current", (ctx: Ctx) => {
    ctx.requireAny(...HANDLERS, "cash_shifts:manage");
    const shift = openShiftOf(ctx.user.id);
    if (!shift) throw notFound(NO_OPEN_SHIFT);
    return cashShiftView(shift);
  }),

  route("get", "/cash-shifts/:shiftId", (ctx: Ctx) => {
    ctx.requireAny(...HANDLERS, "cash_shifts:manage");
    return cashShiftDetailView(getShift(ctx, ctx.params.shiftId));
  }),

  route("post", "/cash-shifts/:shiftId/close", (ctx: Ctx) => {
    ctx.requireAny(...HANDLERS, "cash_shifts:manage");
    const shift = getShift(ctx, ctx.params.shiftId);
    const v = new Validator(ctx.body);
    const counted = v.money("counted", { required: true });
    const reason = v.str("reason", { min: 3, max: 500 });
    v.done();
    if (shift.closing) throw badRequest("This cash shift is already closed");
    const expected = shiftExpected(shift);
    if (expected > MAX_MONEY_CENTS) {
      throw badRequest(`This drawer should hold ${money(expected)}, more than can be recorded; give back cash before closing`);
    }
    const difference = cents(counted!) - expected;
    if (difference !== 0 && !reason) throw badRequest(`The count is ${money(difference)} off; give a reason`);
    shift.closing = {
      counted: money(cents(counted!)),
      expected: money(expected),
      difference: money(difference),
      reason: reason ?? null,
      closed_by: ctx.actor,
      closed_at: nowIso(),
    };
    auditCtx(ctx, {
      action: "cash_shift.closed",
      resource_type: "cash_shift",
      resource_id: shift.id,
      details: { number: shift.number, expected: money(expected), counted: shift.closing.counted, difference: shift.closing.difference, alert: shift.cashier.id !== ctx.user.id },
    });
    return cashShiftView(shift);
  }),
];
