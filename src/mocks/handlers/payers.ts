/** Insurers, companies and patients' policies with them (guide 3.9), as the backend's `payer.py`. */
import type { PayerKind } from "@/api/types";
import { byId, mustFind } from "../domain";
import { badRequest, conflict } from "../lib/errors";
import { created, page, route, type Ctx } from "../lib/http";
import { cents, money } from "../lib/money";
import { uuid } from "../lib/random";
import { nowIso } from "../lib/time";
import { queryBool, querySearch, Validator } from "../lib/validate";
import { db, type PayerRow, type PolicyRow } from "../store";
import { policyView } from "../views";
import { auditCtx } from "./guards";
import { requireNotMerged } from "./patient-chart";
import { getPatient } from "./patients";

const KINDS: readonly PayerKind[] = ["insurance", "corporate"];
const PHONE = /^\+?[0-9 ()-]{3,30}$/;
export const PAYER_INACTIVE = "This payer is no longer active";

export const getPayer = (id: string) => mustFind(db.payers, id, "Payer not found");

function requireFreeName(name: string, current?: PayerRow) {
  if (db.payers.some((p) => p !== current && p.name.toLowerCase() === name.toLowerCase())) {
    throw conflict("A payer with this name already exists");
  }
}

/** Above 0, at most 100, two decimals. */
function coverPercent(v: Validator, opts: { required?: boolean; notNull?: boolean }) {
  const raw = v.money("cover_percent", { ...opts, positive: true });
  if (raw && cents(raw) > 10000) v.push("less_than_equal", ["cover_percent"], "Input should be less than or equal to 100", raw);
  return raw ? money(cents(raw)) : raw;
}

export const payerHandlers = [
  route(
    "get",
    "/payers",
    (ctx: Ctx) => {
      const q = querySearch(ctx.query)?.toLowerCase();
      const all = queryBool(ctx.query, "include_inactive");
      const rows = db.payers
        .filter((p) => (all || p.is_active) && (!q || p.name.toLowerCase().includes(q)))
        .sort((a, b) => a.name.localeCompare(b.name));
      return page(ctx, rows, (p) => p);
    },
    { perms: ["payers:read"] },
  ),

  route(
    "post",
    "/payers",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const name = v.str("name", { required: true, min: 2, max: 100 });
      const kind = v.oneOf("kind", KINDS, { required: true });
      const contact = v.str("contact_person", { min: 2, max: 200 });
      const phone = v.str("phone", { pattern: PHONE });
      const email = v.email("email");
      const address = v.str("address", { max: 500 });
      v.done();
      requireFreeName(name!);
      const now = nowIso();
      const p: PayerRow = {
        id: uuid(),
        name: name!,
        kind: kind!,
        contact_person: contact ?? null,
        phone: phone ?? null,
        email: email ?? null,
        address: address ?? null,
        is_active: true,
        created_at: now,
        updated_at: now,
      };
      db.payers.push(p);
      auditCtx(ctx, { action: "payer.created", resource_type: "payer", resource_id: p.id });
      return created(p);
    },
    { perms: ["payers:manage"] },
  ),

  route("get", "/payers/:payerId", (ctx: Ctx) => getPayer(ctx.params.payerId), { perms: ["payers:read"] }),

  route(
    "patch",
    "/payers/:payerId",
    (ctx: Ctx) => {
      const p = getPayer(ctx.params.payerId);
      const v = new Validator(ctx.body);
      const changes = {
        name: v.str("name", { min: 2, max: 100, notNull: true }),
        kind: v.oneOf("kind", KINDS, { notNull: true }),
        contact_person: v.str("contact_person", { min: 2, max: 200 }),
        phone: v.str("phone", { pattern: PHONE }),
        email: v.email("email"),
        address: v.str("address", { max: 500 }),
        is_active: v.bool("is_active", { notNull: true }),
      };
      v.done();
      if (changes.name) requireFreeName(changes.name, p);
      const sent = Object.fromEntries(Object.entries(changes).filter(([, x]) => x !== undefined));
      Object.assign(p, sent, { updated_at: nowIso() });
      auditCtx(ctx, { action: "payer.updated", resource_type: "payer", resource_id: p.id, details: { fields: Object.keys(sent).sort() } });
      return p;
    },
    { perms: ["payers:manage"] },
  ),

  route(
    "get",
    "/patients/:patientId/policies",
    (ctx: Ctx) => {
      const patient = getPatient(ctx.params.patientId);
      return db.policies
        .filter((p) => p.patient_id === patient.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map(policyView);
    },
    { perms: ["payers:read"] },
  ),

  route(
    "post",
    "/patients/:patientId/policies",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const payerId = v.uuid("payer_id", { required: true });
      const member = v.str("member_number", { required: true, min: 1, max: 50 });
      const percent = coverPercent(v, { required: true });
      const from = v.day("valid_from");
      const until = v.day("valid_until");
      if (from && until && until < from) v.rule("valid_until can't be before valid_from");
      v.done();
      const patient = getPatient(ctx.params.patientId);
      requireNotMerged(patient);
      const payer = byId(db.payers, payerId);
      if (!payer) throw badRequest("Unknown payer");
      if (!payer.is_active) throw badRequest(PAYER_INACTIVE);
      const now = nowIso();
      const p: PolicyRow = {
        id: uuid(),
        patient_id: patient.id,
        payer_id: payer.id,
        member_number: member!,
        cover_percent: percent!,
        valid_from: from ?? null,
        valid_until: until ?? null,
        is_active: true,
        set_by: ctx.actor,
        created_at: now,
        updated_at: now,
      };
      db.policies.push(p);
      auditCtx(ctx, { action: "policy.added", resource_type: "patient_policy", resource_id: p.id, patient_id: patient.id, details: { payer: payer.id, cover_percent: p.cover_percent } });
      return created(policyView(p));
    },
    { perms: ["claims:manage"] },
  ),

  route(
    "patch",
    "/policies/:policyId",
    (ctx: Ctx) => {
      const p = mustFind(db.policies, ctx.params.policyId, "Policy not found");
      const v = new Validator(ctx.body);
      const changes = {
        member_number: v.str("member_number", { min: 1, max: 50, notNull: true }),
        cover_percent: coverPercent(v, { notNull: true }),
        valid_from: v.day("valid_from"),
        valid_until: v.day("valid_until"),
        is_active: v.bool("is_active", { notNull: true }),
      };
      v.done();
      const sent = Object.fromEntries(Object.entries(changes).filter(([, x]) => x !== undefined)) as Partial<PolicyRow>;
      const next = { ...p, ...sent };
      if (next.valid_from && next.valid_until && next.valid_until < next.valid_from) throw badRequest("valid_until can't be before valid_from");
      if (Object.keys(sent).length) Object.assign(p, sent, { set_by: ctx.actor, updated_at: nowIso() });
      auditCtx(ctx, {
        action: "policy.updated",
        resource_type: "patient_policy",
        resource_id: p.id,
        patient_id: p.patient_id,
        details: { fields: Object.keys(sent).sort(), cover_percent: p.cover_percent },
      });
      return policyView(p);
    },
    { perms: ["claims:manage"] },
  ),
];
