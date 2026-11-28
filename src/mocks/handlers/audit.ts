/** Audit log search (guide 3.13). Every search is itself recorded. */
import { audit } from "../domain";
import { page, route, type Ctx } from "../lib/http";
import { dayOf } from "../lib/time";
import { queryDay, ValidationFailed } from "../lib/validate";
import { db } from "../store";

function limited(ctx: Ctx, name: string, max: number) {
  const v = ctx.query.get(name)?.trim();
  if (!v) return undefined;
  if (v.length > max) {
    throw new ValidationFailed([
      { type: "string_too_long", loc: ["query", name], msg: `String should have at most ${max} characters`, input: v, ctx: { max_length: max } },
    ]);
  }
  return v;
}

export const auditHandlers = [
  route(
    "get",
    "/audit-events",
    (ctx: Ctx) => {
      const actorId = ctx.query.get("actor_id");
      const patientId = ctx.query.get("patient_id");
      const action = limited(ctx, "action", 60);
      const resourceType = limited(ctx, "resource_type", 64);
      const resourceId = limited(ctx, "resource_id", 64);
      const from = queryDay(ctx.query, "occurred_from");
      const to = queryDay(ctx.query, "occurred_to");
      const rows = db.audit
        .filter((e) => !actorId || e.actor?.id === actorId)
        .filter((e) => !patientId || e.patient_id === patientId)
        // "payment.received" matches exactly; "payment" matches the whole area.
        .filter((e) => !action || e.action === action || (!action.includes(".") && e.action.startsWith(`${action}.`)))
        .filter((e) => !resourceType || e.resource_type === resourceType)
        .filter((e) => !resourceId || e.resource_id === resourceId)
        .filter((e) => !from || dayOf(e.at) >= from)
        .filter((e) => !to || dayOf(e.at) <= to)
        .sort((a, b) => b.at.localeCompare(a.at));
      const result = page(ctx, rows, (e) => e);
      audit({
        actor: ctx.actor,
        action: "audit.searched",
        details: Object.fromEntries([...ctx.query.entries()].filter(([k]) => k !== "offset" && k !== "limit")),
        request_id: ctx.requestId,
      });
      return result;
    },
    { perms: ["audit:read"] },
  ),
];
