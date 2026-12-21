/**
 * Prescription templates (guide 3.8), as the backend's `prescription_template.py`: each
 * prescriber's own, by name (case ignored); anyone else's is a 404. Every item must name
 * an active medicine when saved; one taken out of use later stays, flagged.
 */
import { byId } from "../domain";
import { badRequest, conflict, notFound } from "../lib/errors";
import { created, noContent, route, type Ctx } from "../lib/http";
import { uuid } from "../lib/random";
import { nowIso } from "../lib/time";
import { Validator } from "../lib/validate";
import { db, type PrescriptionTemplateRow } from "../store";
import { prescriptionTemplateView } from "../views";
import { auditCtx } from "./guards";
import { readPrescriptionItems } from "./prescriptions";

const NAME_TAKEN = "You already have a template with this name";

function mine(ctx: Ctx, id: string): PrescriptionTemplateRow {
  const t = byId(db.prescriptionTemplates, id);
  if (!t || t.owner_id !== ctx.user.id) throw notFound("Prescription template not found");
  return t;
}

function readTemplate(ctx: Ctx, keep?: PrescriptionTemplateRow) {
  const v = new Validator(ctx.body);
  const name = v.str("name", { required: true, min: 2, max: 100 });
  const list = v.list("items", { required: true, min: 1, max: 30 }) ?? [];
  const notes = v.str("notes", { max: 1000 });
  const items = readPrescriptionItems(v, list);
  v.done();
  const unknown = [...new Set(items.map((i) => i.medicine_id))].filter((id) => !byId(db.medicines, id)).sort();
  if (unknown.length) throw badRequest(`Unknown medicine id(s): ${unknown.join(", ")}`);
  const inactive = [...new Set(items.map((i) => byId(db.medicines, i.medicine_id)!).filter((m) => !m.is_active).map((m) => m.name))].sort();
  if (inactive.length) throw badRequest(`These medicines are no longer prescribable: ${inactive.join(", ")}`);
  const same = db.prescriptionTemplates.find((t) => t.owner_id === ctx.user.id && t.name.toLowerCase() === name!.toLowerCase());
  if (same && same !== keep) throw conflict(NAME_TAKEN);
  return { name: name!, notes: notes ?? null, items };
}

export const prescriptionTemplateHandlers = [
  route(
    "get",
    "/prescription-templates",
    (ctx: Ctx) =>
      db.prescriptionTemplates
        .filter((t) => t.owner_id === ctx.user.id)
        .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
        .map(prescriptionTemplateView),
    { perms: ["prescriptions:write"] },
  ),

  route(
    "post",
    "/prescription-templates",
    (ctx: Ctx) => {
      const data = readTemplate(ctx);
      const now = nowIso();
      const t: PrescriptionTemplateRow = { id: uuid(), owner_id: ctx.user.id, ...data, created_at: now, updated_at: now };
      db.prescriptionTemplates.push(t);
      auditCtx(ctx, { action: "prescription_template.created", resource_type: "prescription_template", resource_id: t.id, details: { items: t.items.length } });
      return created(prescriptionTemplateView(t));
    },
    { perms: ["prescriptions:write"] },
  ),

  route("get", "/prescription-templates/:templateId", (ctx: Ctx) => prescriptionTemplateView(mine(ctx, ctx.params.templateId)), {
    perms: ["prescriptions:write"],
  }),

  route(
    "put",
    "/prescription-templates/:templateId",
    (ctx: Ctx) => {
      const t = mine(ctx, ctx.params.templateId);
      Object.assign(t, readTemplate(ctx, t), { updated_at: nowIso() });
      auditCtx(ctx, { action: "prescription_template.updated", resource_type: "prescription_template", resource_id: t.id, details: { items: t.items.length } });
      return prescriptionTemplateView(t);
    },
    { perms: ["prescriptions:write"] },
  ),

  route(
    "delete",
    "/prescription-templates/:templateId",
    (ctx: Ctx) => {
      const t = mine(ctx, ctx.params.templateId);
      db.prescriptionTemplates = db.prescriptionTemplates.filter((x) => x !== t);
      auditCtx(ctx, { action: "prescription_template.deleted", resource_type: "prescription_template", resource_id: t.id });
      return noContent();
    },
    { perms: ["prescriptions:write"] },
  ),
];
