/**
 * Wards and beds (guide 3.15), as the backend's `ward.py`: reference data that is taken
 * out of use, never deleted, and only while nobody is in it; and the bed board.
 */
import type { Bed, BedBoard, DailyCharge, Ward } from "@/api/types";
import { byId, mustFind, occupantOf } from "../domain";
import { badRequest, conflict } from "../lib/errors";
import { created, page, route, type Ctx } from "../lib/http";
import { uuid } from "../lib/random";
import { nowIso } from "../lib/time";
import { queryBool, Validator } from "../lib/validate";
import { db, type BedRow, type WardRow } from "../store";
import { patientRef } from "../views";
import { auditCtx } from "./guards";

const NAME_TAKEN = "A ward with this name already exists";
const LABEL_TAKEN = "This ward already has a bed with this label";
const NOT_A_BED_SERVICE = "A bed's daily charge must be an active bed service";
const WARD_CLOSED = "This ward is no longer in use";
const WARD_OCCUPIED = "This ward still has patients in it";
const BED_OCCUPIED = "This bed has a patient in it";

const byLabel = (a: BedRow, b: BedRow) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0);
const byName = (a: WardRow, b: WardRow) => a.name.localeCompare(b.name);
const bedsOf = (wardId: string) => db.beds.filter((b) => b.ward_id === wardId).sort(byLabel);

export function dailyCharge(serviceId: string): DailyCharge {
  const s = byId(db.services, serviceId)!;
  return { id: s.id, code: s.code, name: s.name, price: s.price };
}

function bedView(b: BedRow): Bed {
  return { id: b.id, ward_id: b.ward_id, label: b.label, daily_charge: dailyCharge(b.service_id), is_active: b.is_active };
}

function wardView(w: WardRow): Ward {
  return { ...w, beds: bedsOf(w.id).map(bedView) };
}

function bedService(serviceId: string): string {
  const s = byId(db.services, serviceId);
  if (!s || !s.is_active || s.category !== "bed") throw badRequest(NOT_A_BED_SERVICE);
  return s.id;
}

function requireFreeName(name: string, current?: WardRow) {
  if (db.wards.some((w) => w !== current && w.name.toLowerCase() === name.toLowerCase())) throw conflict(NAME_TAKEN);
}

function requireFreeLabel(wardId: string, label: string, current?: BedRow) {
  if (db.beds.some((b) => b !== current && b.ward_id === wardId && b.label.toLowerCase() === label.toLowerCase())) {
    throw conflict(LABEL_TAKEN);
  }
}

function board(): BedBoard {
  const wards = db.wards
    .filter((w) => w.is_active)
    .sort(byName)
    .map((w) => {
      const beds = bedsOf(w.id)
        .filter((b) => b.is_active)
        .map((b) => {
          const a = occupantOf(b.id);
          return {
            id: b.id,
            label: b.label,
            daily_charge: dailyCharge(b.service_id),
            occupant: a
              ? { admission_id: a.id, admission_number: a.number, patient: patientRef(a.patient_id), since: a.stays.at(-1)!.started_at }
              : null,
          };
        });
      const occupied = beds.filter((b) => b.occupant).length;
      return { id: w.id, name: w.name, free: beds.length - occupied, occupied, beds };
    });
  return {
    free: wards.reduce((n, w) => n + w.free, 0),
    occupied: wards.reduce((n, w) => n + w.occupied, 0),
    wards,
  };
}

export const wardHandlers = [
  // Before "/wards/:wardId", or "board" would be taken for a ward id.
  route("get", "/wards/board", () => board(), { perms: ["admissions:read"] }),

  route(
    "get",
    "/wards",
    (ctx: Ctx) => page(ctx, db.wards.filter((w) => queryBool(ctx.query, "include_inactive") || w.is_active).sort(byName), wardView),
    { perms: ["admissions:read"] },
  ),

  route(
    "post",
    "/wards",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const name = v.str("name", { required: true, min: 2, max: 100 });
      v.done();
      requireFreeName(name!);
      const now = nowIso();
      const w: WardRow = { id: uuid(), name: name!, is_active: true, created_at: now, updated_at: now };
      db.wards.push(w);
      auditCtx(ctx, { action: "ward.created", resource_type: "ward", resource_id: w.id });
      return created(wardView(w));
    },
    { perms: ["wards:manage"] },
  ),

  route(
    "patch",
    "/wards/:wardId",
    (ctx: Ctx) => {
      const w = mustFind(db.wards, ctx.params.wardId, "Ward not found");
      const v = new Validator(ctx.body);
      const name = v.str("name", { notNull: true, min: 2, max: 100 });
      const active = v.bool("is_active", { notNull: true });
      v.done();
      if (name) requireFreeName(name, w);
      if (active === false && bedsOf(w.id).some((b) => occupantOf(b.id))) throw badRequest(WARD_OCCUPIED);
      if (name) w.name = name;
      if (active != null) w.is_active = active;
      w.updated_at = nowIso();
      auditCtx(ctx, { action: "ward.updated", resource_type: "ward", resource_id: w.id, details: { fields: Object.keys(ctx.body).sort() } });
      return wardView(w);
    },
    { perms: ["wards:manage"] },
  ),

  route(
    "post",
    "/wards/:wardId/beds",
    (ctx: Ctx) => {
      const w = mustFind(db.wards, ctx.params.wardId, "Ward not found");
      const v = new Validator(ctx.body);
      const label = v.str("label", { required: true, min: 1, max: 50 });
      const serviceId = v.uuid("service_id", { required: true });
      v.done();
      if (!w.is_active) throw badRequest(WARD_CLOSED);
      requireFreeLabel(w.id, label!);
      const b: BedRow = { id: uuid(), ward_id: w.id, label: label!, service_id: bedService(serviceId!), is_active: true };
      db.beds.push(b);
      auditCtx(ctx, { action: "bed.created", resource_type: "bed", resource_id: b.id, details: { ward: w.name } });
      return created(bedView(b));
    },
    { perms: ["wards:manage"] },
  ),

  route(
    "patch",
    "/beds/:bedId",
    (ctx: Ctx) => {
      const b = mustFind(db.beds, ctx.params.bedId, "Bed not found");
      const v = new Validator(ctx.body);
      const label = v.str("label", { notNull: true, min: 1, max: 50 });
      const serviceId = v.uuid("service_id", { notNull: true });
      const active = v.bool("is_active", { notNull: true });
      v.done();
      if (label) requireFreeLabel(b.ward_id, label, b);
      const service = serviceId ? bedService(serviceId) : null;
      if (active === false && occupantOf(b.id)) throw badRequest(BED_OCCUPIED);
      if (label) b.label = label;
      if (service) b.service_id = service;
      if (active != null) b.is_active = active;
      auditCtx(ctx, { action: "bed.updated", resource_type: "bed", resource_id: b.id, details: { fields: Object.keys(ctx.body).sort() } });
      return bedView(b);
    },
    { perms: ["wards:manage"] },
  ),
];
