/**
 * Suppliers, purchase orders and deliveries (guide 3.10), as the backend's
 * `supplier.py`, `purchase_order.py` and `delivery.py`: one author per order, someone else
 * approves, deliveries never by the approver and never more than is outstanding.
 */
import type { PurchaseOrderStatus } from "@/api/types";
import { addMovement, byId, mustFind, nextNumber } from "../domain";
import { badRequest, conflict, forbidden } from "../lib/errors";
import { created, page, route, type Ctx } from "../lib/http";
import { money } from "../lib/money";
import { uuid } from "../lib/random";
import { queryBool, queryDay, querySearch, Validator } from "../lib/validate";
import { dayOf, nowIso, today } from "../lib/time";
import { db, type BatchRow, type DeliveryRow, type PurchaseOrderRow, type SupplierRow } from "../store";
import { fullyReceived, purchaseOrderSummaryView, purchaseOrderView, receivedByLine, supplierView } from "../views";
import { auditCtx } from "./guards";

const READERS = ["purchasing:order", "purchasing:approve", "pharmacy:read"];
const STATUSES: readonly PurchaseOrderStatus[] = ["draft", "submitted", "approved", "closed", "cancelled"];
const NAME_TAKEN = "A supplier with this name already exists";
const PHONE = /^\+?[0-9 ()-]{3,30}$/;
const NOT_AUTHOR = "Only the person who wrote this order can change it";
const NOT_A_DRAFT = "Only a draft can be changed or submitted";
const NOT_SUBMITTED = "Only a submitted order can be approved or rejected";

export const getSupplier = (id: string) => mustFind(db.suppliers, id, "Supplier not found");
export const getOrder = (id: string) => mustFind(db.purchaseOrders, id, "Purchase order not found");

function readable(ctx: Ctx) {
  ctx.requireAny(...READERS);
}

function activeSupplier(id: string) {
  const sup = getSupplier(id);
  if (!sup.is_active) throw badRequest("This supplier is no longer active");
  return sup;
}

function nameTaken(name: string, current?: SupplierRow) {
  const other = db.suppliers.find((s) => s.name.toLowerCase() === name.toLowerCase());
  if (other && other !== current) throw conflict(NAME_TAKEN);
}

/** Supplier, note and lines of a draft, checked as the backend's `PurchaseOrderDraft`. */
function readDraft(ctx: Ctx) {
  const v = new Validator(ctx.body);
  const supplierId = v.uuid("supplier_id", { required: true });
  const note = v.str("note", { max: 500 });
  const list = v.list("lines", { required: true, min: 1, max: 100 }) ?? [];
  const lines: PurchaseOrderRow["lines"] = [];
  list.forEach((raw, i) => {
    const iv = new Validator((raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>, ["body", "lines", i], v.errors);
    const medicineId = iv.uuid("medicine_id", { required: true });
    const quantity = iv.int("quantity", { required: true, min: 1, max: 1_000_000 });
    const cost = iv.money("unit_cost");
    if (medicineId && quantity) lines.push({ id: uuid(), medicine_id: medicineId, quantity, unit_cost: cost ? money(Math.round(Number(cost) * 100)) : null });
  });
  if (new Set(lines.map((l) => l.medicine_id)).size < lines.length) {
    v.rule("Name each medicine once; put the whole quantity on one line");
  }
  v.done();
  const supplier = activeSupplier(supplierId!);
  const unknown = lines.filter((l) => !byId(db.medicines, l.medicine_id));
  if (unknown.length) throw badRequest(`Unknown medicine id(s): ${unknown.map((l) => l.medicine_id).join(", ")}`);
  if (lines.some((l) => !byId(db.medicines, l.medicine_id)!.is_active)) throw badRequest("This medicine is no longer in use");
  return { supplier, note: note ?? null, lines };
}

function requireAuthorOfDraft(ctx: Ctx, o: PurchaseOrderRow) {
  if (o.status !== "draft") throw badRequest(NOT_A_DRAFT);
  if (o.created_by.id !== ctx.user.id) throw forbidden(NOT_AUTHOR);
}

function requireSubmittedBySomeoneElse(ctx: Ctx, o: PurchaseOrderRow, verb: string) {
  if (o.status !== "submitted") throw badRequest(NOT_SUBMITTED);
  if (o.created_by.id === ctx.user.id) throw forbidden(`You can't ${verb} an order you wrote`);
}

/** The supplier and every medicine still in use (backend `_require_orderable`). */
function requireOrderable(o: PurchaseOrderRow) {
  activeSupplier(o.supplier_id);
  const inactive = o.lines.map((l) => byId(db.medicines, l.medicine_id)!).filter((m) => !m.is_active).map((m) => m.name).sort();
  if (inactive.length) throw badRequest(`No longer in use: ${inactive.join(", ")}`);
}

function record(ctx: Ctx, action: string, o: PurchaseOrderRow) {
  auditCtx(ctx, {
    action,
    resource_type: "purchase_order",
    resource_id: o.id,
    details: { number: o.number, supplier: o.supplier_id, lines: o.lines.length },
  });
}

function reasonOf(ctx: Ctx) {
  const v = new Validator(ctx.body);
  const reason = v.str("reason", { required: true, min: 3, max: 500 });
  v.done();
  return reason!;
}

export const purchasingHandlers = [
  /* --------------------------------------------------------- suppliers */
  route("get", "/suppliers", (ctx: Ctx) => {
    readable(ctx);
    const q = querySearch(ctx.query)?.toLowerCase();
    const all = queryBool(ctx.query, "include_inactive");
    const rows = db.suppliers
      .filter((s) => all || s.is_active)
      .filter((s) => !q || s.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
    return page(ctx, rows, supplierView);
  }),

  route(
    "post",
    "/suppliers",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const name = v.str("name", { required: true, min: 2, max: 100 });
      const contact = v.str("contact_person", { min: 2, max: 200 });
      const phone = v.str("phone", { pattern: PHONE });
      const email = v.email("email");
      const address = v.str("address", { max: 500 });
      v.done();
      nameTaken(name!);
      const now = nowIso();
      const sup: SupplierRow = {
        id: uuid(),
        name: name!,
        contact_person: contact ?? null,
        phone: phone ?? null,
        email: email ?? null,
        address: address ?? null,
        is_active: true,
        created_at: now,
        updated_at: now,
      };
      db.suppliers.push(sup);
      auditCtx(ctx, { action: "supplier.created", resource_type: "supplier", resource_id: sup.id });
      return created(supplierView(sup));
    },
    { perms: ["purchasing:order"] },
  ),

  route("get", "/suppliers/:supplierId", (ctx: Ctx) => {
    readable(ctx);
    return supplierView(getSupplier(ctx.params.supplierId));
  }),

  route(
    "patch",
    "/suppliers/:supplierId",
    (ctx: Ctx) => {
      const sup = getSupplier(ctx.params.supplierId);
      const v = new Validator(ctx.body);
      const name = v.str("name", { min: 2, max: 100, notNull: true });
      const contact = v.str("contact_person", { min: 2, max: 200 });
      const phone = v.str("phone", { pattern: PHONE });
      const email = v.email("email");
      const address = v.str("address", { max: 500 });
      const active = v.bool("is_active", { notNull: true });
      v.done();
      if (name !== undefined) nameTaken(name!, sup);
      const changed: string[] = [];
      const set = <K extends keyof SupplierRow>(k: K, val: SupplierRow[K] | undefined) => {
        if (val === undefined) return;
        sup[k] = val;
        changed.push(String(k));
      };
      set("name", name ?? undefined);
      set("contact_person", contact);
      set("phone", phone);
      set("email", email);
      set("address", address);
      set("is_active", active ?? undefined);
      sup.updated_at = nowIso();
      auditCtx(ctx, { action: "supplier.updated", resource_type: "supplier", resource_id: sup.id, details: { fields: changed.sort() } });
      return supplierView(sup);
    },
    { perms: ["purchasing:order"] },
  ),

  /* --------------------------------------------------- purchase orders */
  route("get", "/purchase-orders", (ctx: Ctx) => {
    readable(ctx);
    const supplierId = ctx.query.get("supplier_id");
    const status = ctx.query.get("status") as PurchaseOrderStatus | null;
    if (status && !STATUSES.includes(status)) throw badRequest("Unknown status");
    const outstanding = queryBool(ctx.query, "outstanding_only");
    const from = queryDay(ctx.query, "created_from");
    const to = queryDay(ctx.query, "created_to");
    const rows = db.purchaseOrders
      .filter((o) => !supplierId || o.supplier_id === supplierId)
      .filter((o) => !status || o.status === status)
      .filter((o) => !outstanding || (o.status === "approved" && !fullyReceived(o)))
      .filter((o) => (!from || dayOf(o.created_at) >= from) && (!to || dayOf(o.created_at) <= to))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return page(ctx, rows, purchaseOrderSummaryView);
  }),

  route(
    "post",
    "/purchase-orders",
    (ctx: Ctx) => {
      const draft = readDraft(ctx);
      const o: PurchaseOrderRow = {
        id: uuid(),
        number: nextNumber("purchaseOrder"),
        supplier_id: draft.supplier.id,
        status: "draft",
        note: draft.note,
        created_by: ctx.actor,
        created_at: nowIso(),
        submitted_at: null,
        approved_by: null,
        approved_at: null,
        closed_by: null,
        closed_at: null,
        close_reason: null,
        rejection_reason: null,
        lines: draft.lines,
      };
      db.purchaseOrders.push(o);
      record(ctx, "purchase_order.created", o);
      return created(purchaseOrderView(o));
    },
    { perms: ["purchasing:order"] },
  ),

  route("get", "/purchase-orders/:orderId", (ctx: Ctx) => {
    readable(ctx);
    return purchaseOrderView(getOrder(ctx.params.orderId));
  }),

  route(
    "put",
    "/purchase-orders/:orderId",
    (ctx: Ctx) => {
      const o = getOrder(ctx.params.orderId);
      requireAuthorOfDraft(ctx, o);
      const draft = readDraft(ctx);
      o.supplier_id = draft.supplier.id;
      o.note = draft.note;
      // A medicine kept on the order keeps its line (and id).
      o.lines = draft.lines.map((l) => {
        const kept = o.lines.find((x) => x.medicine_id === l.medicine_id);
        return kept ? { ...kept, quantity: l.quantity, unit_cost: l.unit_cost } : l;
      });
      record(ctx, "purchase_order.updated", o);
      return purchaseOrderView(o);
    },
    { perms: ["purchasing:order"] },
  ),

  route(
    "post",
    "/purchase-orders/:orderId/submit",
    (ctx: Ctx) => {
      const o = getOrder(ctx.params.orderId);
      requireAuthorOfDraft(ctx, o);
      requireOrderable(o);
      o.status = "submitted";
      o.submitted_at = nowIso();
      o.rejection_reason = null;
      record(ctx, "purchase_order.submitted", o);
      return purchaseOrderView(o);
    },
    { perms: ["purchasing:order"] },
  ),

  route(
    "post",
    "/purchase-orders/:orderId/approve",
    (ctx: Ctx) => {
      const o = getOrder(ctx.params.orderId);
      requireSubmittedBySomeoneElse(ctx, o, "approve");
      requireOrderable(o);
      o.status = "approved";
      o.approved_by = ctx.actor;
      o.approved_at = nowIso();
      record(ctx, "purchase_order.approved", o);
      return purchaseOrderView(o);
    },
    { perms: ["purchasing:approve"] },
  ),

  route(
    "post",
    "/purchase-orders/:orderId/reject",
    (ctx: Ctx) => {
      const o = getOrder(ctx.params.orderId);
      const reason = reasonOf(ctx);
      requireSubmittedBySomeoneElse(ctx, o, "reject");
      o.status = "draft";
      o.submitted_at = null;
      o.rejection_reason = reason;
      record(ctx, "purchase_order.rejected", o);
      return purchaseOrderView(o);
    },
    { perms: ["purchasing:approve"] },
  ),

  route(
    "post",
    "/purchase-orders/:orderId/cancel",
    (ctx: Ctx) => {
      const o = getOrder(ctx.params.orderId);
      if (o.status !== "draft" && o.status !== "submitted") throw badRequest("Only a draft or submitted order can be cancelled");
      if (o.created_by.id !== ctx.user.id) throw forbidden(NOT_AUTHOR);
      o.status = "cancelled";
      record(ctx, "purchase_order.cancelled", o);
      return purchaseOrderView(o);
    },
    { perms: ["purchasing:order"] },
  ),

  route("post", "/purchase-orders/:orderId/close", (ctx: Ctx) => {
    ctx.requireAny("purchasing:order", "purchasing:approve");
    const o = getOrder(ctx.params.orderId);
    const reason = reasonOf(ctx);
    if (o.status !== "approved") throw badRequest("Only an approved order can be closed");
    o.status = "closed";
    o.closed_by = ctx.actor;
    o.closed_at = nowIso();
    o.close_reason = reason;
    record(ctx, "purchase_order.closed", o);
    return purchaseOrderView(o);
  }),

  /* -------------------------------------------------------- deliveries */
  route(
    "post",
    "/purchase-orders/:orderId/deliveries",
    (ctx: Ctx) => {
      const o = getOrder(ctx.params.orderId);
      const v = new Validator(ctx.body);
      const challan = v.str("challan_number", { required: true, min: 1, max: 50 });
      const note = v.str("note", { max: 500 });
      const list = v.list("lines", { required: true, min: 1, max: 100 }) ?? [];
      const wanted: { order_line_id: string; batch_number: string; expiry_date: string; quantity: number; unit_cost: string | null | undefined }[] = [];
      list.forEach((raw, i) => {
        const iv = new Validator((raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>, ["body", "lines", i], v.errors);
        const lineId = iv.uuid("order_line_id", { required: true });
        const batch = iv.str("batch_number", { required: true, min: 1, max: 50 });
        const expiry = iv.day("expiry_date", { required: true });
        const quantity = iv.int("quantity", { required: true, min: 1, max: 1_000_000 });
        const cost = iv.money("unit_cost");
        if (lineId && batch && expiry && quantity) {
          wanted.push({ order_line_id: lineId, batch_number: batch, expiry_date: expiry, quantity, unit_cost: cost === undefined ? undefined : cost === null ? null : money(Math.round(Number(cost) * 100)) });
        }
      });
      v.done();

      // Every check before any write (backend `DeliveryService.receive`).
      if (o.status !== "approved") throw badRequest("Deliveries can only be received against an approved order");
      if (o.approved_by?.id === ctx.user.id) throw forbidden("The approver of an order can't receive its deliveries");
      const got = receivedByLine(o.id);
      if (o.lines.every((l) => l.quantity <= (got.get(l.id) ?? 0))) throw badRequest("Everything on this order has already arrived");
      const arriving = new Map<string, number>();
      for (const w of wanted) {
        if (!o.lines.some((l) => l.id === w.order_line_id)) throw badRequest("That line isn't on this order");
        arriving.set(w.order_line_id, (arriving.get(w.order_line_id) ?? 0) + w.quantity);
      }
      for (const [lineId, n] of arriving) {
        const line = o.lines.find((l) => l.id === lineId)!;
        const left = line.quantity - (got.get(lineId) ?? 0);
        if (n > left) throw badRequest(`Only ${Math.max(0, left)} of ${byId(db.medicines, line.medicine_id)!.name} is still on order`);
      }
      const groups = new Map<string, typeof wanted>();
      for (const w of wanted) {
        const line = o.lines.find((l) => l.id === w.order_line_id)!;
        const med = byId(db.medicines, line.medicine_id)!;
        if (!med.is_active) throw badRequest("This medicine is no longer in use");
        if (w.expiry_date <= today()) throw badRequest("This batch has already expired");
        const key = `${med.id}\u0000${w.batch_number}`;
        groups.set(key, [...(groups.get(key) ?? []), w]);
      }
      for (const [key, ws] of groups) {
        const [medId, batchNumber] = key.split("\u0000");
        const existing = db.batches.find((b) => b.medicine_id === medId && b.batch_number === batchNumber);
        const expiry = existing ? existing.expiry_date : ws[0].expiry_date;
        for (const w of ws) {
          if (w.expiry_date !== expiry) {
            throw badRequest(`Batch ${batchNumber} of ${byId(db.medicines, medId)!.name} expires on ${expiry}, not ${w.expiry_date}`);
          }
        }
      }

      const sup = getSupplier(o.supplier_id);
      const now = Date.now();
      const d: DeliveryRow = {
        id: uuid(),
        number: nextNumber("delivery"),
        order_id: o.id,
        challan_number: challan!,
        note: note ?? null,
        received_by: ctx.actor,
        received_at: nowIso(),
        lines: [],
      };
      for (const [key, ws] of groups) {
        const [medId, batchNumber] = key.split("\u0000");
        const units = ws.reduce((s, w) => s + w.quantity, 0);
        const costOf = (w: (typeof ws)[number]) => (w.unit_cost !== undefined && w.unit_cost !== null ? w.unit_cost : o.lines.find((l) => l.id === w.order_line_id)!.unit_cost);
        let batch = db.batches.find((b) => b.medicine_id === medId && b.batch_number === batchNumber);
        if (batch) batch.quantity_received += units;
        else {
          batch = {
            id: uuid(),
            medicine_id: medId,
            batch_number: batchNumber,
            expiry_date: ws[0].expiry_date,
            quantity_received: units,
            quantity_on_hand: 0,
            unit_cost: costOf(ws[0]),
            supplier: sup.name,
            received_at: nowIso(),
            expiry_corrections: [],
          } satisfies BatchRow;
          db.batches.push(batch);
        }
        for (const w of ws) {
          d.lines.push({ id: uuid(), order_line_id: w.order_line_id, batch_id: batch.id, quantity: w.quantity, unit_cost: costOf(w) });
          addMovement(batch, "received", w.quantity, null, d.number, ctx.actor, now);
        }
      }
      db.deliveries.push(d);
      auditCtx(ctx, {
        action: "delivery.received",
        resource_type: "delivery",
        resource_id: d.id,
        details: { number: d.number, order: o.number, lines: d.lines.length, units: d.lines.reduce((s, l) => s + l.quantity, 0) },
      });
      return created(purchaseOrderView(o));
    },
    { perms: ["pharmacy:manage"] },
  ),
];
