/** Medicine catalogue, batches, the stock ledger, alerts and dispensing (guide 3.10, 7.6). */
import type { MedicineForm, MovementKind } from "@/api/types";
import { addMovement, audit, dispense, EXPIRY_WARNING_DAYS, isExpired, mustFind, stockOf } from "../domain";
import { badRequest, conflict } from "../lib/errors";
import { created, page, route, type Ctx } from "../lib/http";
import { cents, money } from "../lib/money";
import { uuid } from "../lib/random";
import { addDays, nowIso, today } from "../lib/time";
import { queryBool, queryInt, querySearch, Validator } from "../lib/validate";
import { db, type BatchRow, type MedicineRow } from "../store";
import { batchView, dispensationView, dispensingStatusView, expiringView, medicineView, movementView, stockRowView } from "../views";
import { auditCtx } from "./guards";
import { getPrescription, patientOfPrescription } from "./prescriptions";

const FORMS: readonly MedicineForm[] = [
  "tablet", "capsule", "syrup", "suspension", "injection", "infusion", "cream", "ointment", "drops", "inhaler", "suppository", "powder", "other",
];
const CATALOGUE_FIELDS = ["name", "generic_name", "form", "strength", "drug_class", "reorder_level", "is_active"];

const getMedicine = (id: string) => mustFind(db.medicines, id, "Medicine not found");
const getBatch = (id: string) => mustFind(db.batches, id, "Batch not found");

const sameMedicine = (a: { name: string; form: string; strength: string | null }, b: MedicineRow) =>
  a.name.toLowerCase() === b.name.toLowerCase() && a.form === b.form && (a.strength ?? "").toLowerCase() === (b.strength ?? "").toLowerCase();

export const pharmacyHandlers = [
  /* --------------------------------------------------------- catalogue */
  route(
    "get",
    "/medicines",
    (ctx: Ctx) => {
      const q = querySearch(ctx.query)?.toLowerCase();
      const form = ctx.query.get("form");
      const all = queryBool(ctx.query, "include_inactive");
      const otcOnly = queryBool(ctx.query, "otc");
      const rows = db.medicines
        .filter((m) => all || m.is_active)
        .filter((m) => !otcOnly || m.otc)
        .filter((m) => !form || m.form === form)
        .filter((m) => !q || m.name.toLowerCase().includes(q) || (m.generic_name ?? "").toLowerCase().includes(q))
        .sort((a, b) => a.name.localeCompare(b.name) || (a.strength ?? "").localeCompare(b.strength ?? ""));
      return page(ctx, rows, medicineView);
    },
    { perms: ["medicines:read"] },
  ),

  route(
    "post",
    "/medicines",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const name = v.str("name", { required: true, min: 2, max: 150 });
      const generic = v.str("generic_name", { min: 2, max: 150 });
      const form = v.oneOf("form", FORMS, { required: true });
      const strength = v.str("strength", { required: true, min: 1, max: 50 });
      const price = v.money("unit_price");
      const reorder = v.int("reorder_level", { min: 0, max: 1_000_000 });
      const drugClass = v.str("drug_class", { min: 2, max: 100 });
      const otc = v.bool("otc", { notNull: true });
      v.done();
      if (price) ctx.require("medicines:price");
      if (otc === true) ctx.require("pharmacy:manage");
      if (db.medicines.some((m) => sameMedicine({ name: name!, form: form!, strength: strength! }, m))) {
        throw conflict("This medicine (same name, form and strength) is already in the catalogue");
      }
      const m: MedicineRow = {
        id: uuid(),
        name: name!,
        generic_name: generic ?? null,
        form: form!,
        strength: strength!,
        drug_class: drugClass ?? null,
        unit_price: price ? money(cents(price)) : null,
        reorder_level: reorder ?? 0,
        otc: otc ?? false,
        is_active: true,
        created_at: nowIso(),
      };
      db.medicines.push(m);
      auditCtx(ctx, { action: "medicine.created", resource_type: "medicine", resource_id: m.id, details: { name: m.name } });
      return created(medicineView(m));
    },
    { perms: ["medicines:manage"] },
  ),

  route("get", "/medicines/:medicineId", (ctx: Ctx) => medicineView(getMedicine(ctx.params.medicineId)), {
    perms: ["medicines:read"],
  }),

  route("patch", "/medicines/:medicineId", (ctx: Ctx) => {
    ctx.requireAny("medicines:manage", "medicines:price");
    const m = getMedicine(ctx.params.medicineId);
    const v = new Validator(ctx.body);
    const name = v.str("name", { min: 2, max: 150, notNull: true });
    const generic = v.str("generic_name", { min: 2, max: 150 });
    const form = v.oneOf("form", FORMS, { notNull: true });
    const strength = v.str("strength", { min: 1, max: 50, notNull: true });
    const price = v.money("unit_price", { notNull: m.unit_price !== null });
    const reorder = v.int("reorder_level", { min: 0, max: 1_000_000, notNull: true });
    const active = v.bool("is_active", { notNull: true });
    const drugClass = v.str("drug_class", { min: 2, max: 100 });
    const otc = v.bool("otc", { notNull: true });
    v.done();
    if (CATALOGUE_FIELDS.some((f) => v.has(f))) ctx.require("medicines:manage");
    // Guide 3.10: only pharmacy:manage changes `otc`.
    if (typeof otc === "boolean" && otc !== m.otc) ctx.require("pharmacy:manage");
    const newPrice = price ? money(cents(price)) : price;
    if (newPrice !== undefined && newPrice !== m.unit_price) ctx.require("medicines:price");
    const next = { name: name ?? m.name, form: form ?? m.form, strength: strength ?? m.strength };
    if (db.medicines.some((x) => x.id !== m.id && sameMedicine(next, x))) {
      throw conflict("This medicine (same name, form and strength) is already in the catalogue");
    }
    const before = m.unit_price;
    if (name) m.name = name;
    if (generic !== undefined) m.generic_name = generic;
    if (form) m.form = form;
    if (strength) m.strength = strength;
    if (newPrice !== undefined) m.unit_price = newPrice;
    if (typeof reorder === "number") m.reorder_level = reorder;
    if (typeof active === "boolean") m.is_active = active;
    if (drugClass !== undefined) m.drug_class = drugClass;
    if (typeof otc === "boolean") m.otc = otc;
    auditCtx(ctx, {
      action: before !== m.unit_price ? "medicine.price_changed" : "medicine.updated",
      resource_type: "medicine",
      resource_id: m.id,
      details: before !== m.unit_price ? { from: before, to: m.unit_price } : { fields: Object.keys(ctx.body) },
    });
    return medicineView(m);
  }),

  /* ----------------------------------------------------------- batches */
  route(
    "get",
    "/medicines/:medicineId/batches",
    (ctx: Ctx) => {
      const m = getMedicine(ctx.params.medicineId);
      const all = queryBool(ctx.query, "include_empty");
      return db.batches
        .filter((b) => b.medicine_id === m.id && (all || b.quantity_on_hand > 0))
        .sort((a, b) => a.expiry_date.localeCompare(b.expiry_date) || a.received_at.localeCompare(b.received_at))
        .map(batchView);
    },
    { perms: ["pharmacy:read"] },
  ),

  route(
    "post",
    "/medicines/:medicineId/batches",
    (ctx: Ctx) => {
      const m = getMedicine(ctx.params.medicineId);
      const v = new Validator(ctx.body);
      const number = v.str("batch_number", { required: true, min: 1, max: 50 });
      const expiry = v.day("expiry_date", { required: true });
      const quantity = v.int("quantity", { required: true, min: 1, max: 1_000_000 });
      const cost = v.money("unit_cost");
      const supplier = v.str("supplier", { min: 1, max: 200 });
      v.done();
      if (!m.is_active) throw badRequest("This medicine is deactivated");
      if (expiry! <= today()) throw badRequest("The expiry date must be after today");
      if (db.batches.some((b) => b.medicine_id === m.id && b.batch_number.toLowerCase() === number!.toLowerCase())) {
        throw conflict(`Batch ${number} is already recorded for this medicine`);
      }
      const now = Date.now();
      const b: BatchRow = {
        id: uuid(),
        medicine_id: m.id,
        batch_number: number!,
        expiry_date: expiry!,
        quantity_received: quantity!,
        quantity_on_hand: 0,
        unit_cost: cost ? money(cents(cost)) : null,
        supplier: supplier ?? null,
        received_at: nowIso(),
        expiry_corrections: [],
      };
      db.batches.push(b);
      addMovement(b, "received", quantity!, null, null, ctx.actor, now);
      auditCtx(ctx, { action: "stock.received", resource_type: "batch", resource_id: b.id, details: { medicine: m.name, quantity } });
      return created(batchView(b));
    },
    { perms: ["pharmacy:manage"] },
  ),

  route("get", "/batches/:batchId", (ctx: Ctx) => batchView(getBatch(ctx.params.batchId)), { perms: ["pharmacy:read"] }),

  route(
    "get",
    "/batches/:batchId/movements",
    (ctx: Ctx) => {
      const b = getBatch(ctx.params.batchId);
      return db.movements
        .filter((m) => m.batch_id === b.id)
        .sort((x, y) => x.recorded_at.localeCompare(y.recorded_at))
        .map(movementView);
    },
    { perms: ["pharmacy:read"] },
  ),

  route(
    "post",
    "/batches/:batchId/adjustments",
    (ctx: Ctx) => {
      const b = getBatch(ctx.params.batchId);
      const v = new Validator(ctx.body);
      const kind = v.oneOf<MovementKind>("kind", ["adjustment", "write_off"], { required: true });
      const quantity = v.int("quantity", { required: true, min: -1_000_000, max: 1_000_000 });
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      if (quantity === 0) v.push("value_error", ["quantity"], "Value error, The quantity can't be 0", 0);
      if (kind === "write_off" && typeof quantity === "number" && quantity > 0) v.rule("A write-off takes stock away: use a negative quantity");
      v.done();
      if (b.quantity_on_hand + quantity! < 0) {
        throw conflict(`Only ${b.quantity_on_hand} units are on hand in this batch; that would take it below zero`);
      }
      const m = addMovement(b, kind!, quantity!, reason!, null, ctx.actor, Date.now());
      audit({
        actor: ctx.actor,
        action: kind === "write_off" ? "stock.written_off" : "stock.adjusted",
        resource_type: "batch",
        resource_id: b.id,
        details: { quantity, balance_after: m.balance_after },
        request_id: ctx.requestId,
      });
      return created(movementView(m));
    },
    { perms: ["pharmacy:manage"] },
  ),

  /* ------------------------------------------------------------ alerts */
  route(
    "get",
    "/pharmacy/stock",
    () => db.medicines.filter((m) => m.is_active).sort((a, b) => a.name.localeCompare(b.name)).map(stockRowView),
    { perms: ["pharmacy:read"] },
  ),

  route(
    "get",
    "/pharmacy/low-stock",
    () =>
      db.medicines
        .filter((m) => m.is_active && stockOf(m.id).usable <= m.reorder_level)
        .sort((a, b) => stockOf(a.id).usable - stockOf(b.id).usable)
        .map(stockRowView),
    { perms: ["pharmacy:read"] },
  ),

  route(
    "get",
    "/pharmacy/expiring",
    (ctx: Ctx) => {
      const days = queryInt(ctx.query, "days", EXPIRY_WARNING_DAYS, 0, 730);
      const until = addDays(today(), days);
      return db.batches
        .filter((b) => b.quantity_on_hand > 0 && (isExpired(b) || b.expiry_date <= until))
        .sort((a, b) => a.expiry_date.localeCompare(b.expiry_date))
        .map(expiringView);
    },
    { perms: ["pharmacy:read"] },
  ),

  /* -------------------------------------------------------- dispensing */
  route(
    "get",
    "/prescriptions/:prescriptionId/dispensing",
    (ctx: Ctx) => {
      const rx = getPrescription(ctx.params.prescriptionId);
      auditCtx(ctx, { action: "prescription.viewed", resource_type: "prescription", resource_id: rx.id, patient_id: patientOfPrescription(rx) });
      return dispensingStatusView(rx);
    },
    { perms: ["pharmacy:read", "prescriptions:read"] },
  ),

  route(
    "post",
    "/prescriptions/:prescriptionId/dispense",
    (ctx: Ctx) => {
      const rx = getPrescription(ctx.params.prescriptionId);
      const v = new Validator(ctx.body);
      const list = v.list("items", { required: true, min: 1, max: 30 }) ?? [];
      const lines: { prescription_item_id: string; quantity: number }[] = [];
      list.forEach((raw, i) => {
        const iv = new Validator((raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>, ["body", "items", i], v.errors);
        const itemId = iv.uuid("prescription_item_id", { required: true });
        const qty = iv.int("quantity", { required: true, min: 1, max: 100_000 });
        if (itemId && qty) lines.push({ prescription_item_id: itemId, quantity: qty });
      });
      v.done();
      const d = dispense(rx, lines, ctx.actor, Date.now());
      auditCtx(ctx, {
        action: "prescription.dispensed",
        resource_type: "prescription",
        resource_id: rx.id,
        patient_id: patientOfPrescription(rx),
        details: { dispensation_id: d.id, invoice_id: d.invoice_id },
      });
      return created(dispensationView(d));
    },
    { perms: ["pharmacy:dispense"] },
  ),
];
