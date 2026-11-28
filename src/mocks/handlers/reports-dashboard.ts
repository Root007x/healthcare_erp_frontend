/** Reports (JSON or CSV) and today's dashboard (guide 3.11). */
import { HttpResponse } from "msw";
import type { AppointmentStatus, Dashboard, Report } from "@/api/types";
import { CURRENCY, EXPIRY_WARNING_DAYS, invoiceFigures, isExpired, reportPeriod, stockOf } from "../domain";
import { route, type Ctx } from "../lib/http";
import { cents, money } from "../lib/money";
import { addDays, dayOf, HOSPITAL_TZ, today } from "../lib/time";
import { queryDay, ValidationFailed } from "../lib/validate";
import { db } from "../store";

type Row = Record<string, string | number>;

function wantsCsv(ctx: Ctx): boolean {
  const f = ctx.query.get("format");
  if (!f || f === "json") return false;
  if (f === "csv") return true;
  throw new ValidationFailed([
    { type: "enum", loc: ["query", "format"], msg: "Input should be 'json' or 'csv'", input: f, ctx: { expected: "'json' or 'csv'" } },
  ]);
}

function csvCell(v: string | number) {
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function csvResponse(name: string, from: string, to: string, rows: Row[], columns: string[]) {
  const lines = [columns.join(","), ...rows.map((r) => columns.map((c) => csvCell(r[c] ?? "")).join(","))];
  const filename = `${name}_${from}_${to}.csv`;
  return new HttpResponse(`﻿${lines.join("\r\n")}\r\n`, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}

function periodOf(ctx: Ctx) {
  return reportPeriod(queryDay(ctx.query, "date_from"), queryDay(ctx.query, "date_to"));
}

const sumRows = (rows: Row[], keys: string[], moneyKeys: string[]): Row => {
  const totals: Row = {};
  for (const k of keys) totals[k] = rows.reduce((s, r) => s + Number(r[k] ?? 0), 0);
  for (const k of moneyKeys) totals[k] = money(rows.reduce((s, r) => s + cents(String(r[k] ?? "0")), 0));
  return totals;
};

export const reportHandlers = [
  /* ----------------------------------------------------------- revenue */
  route(
    "get",
    "/reports/revenue",
    (ctx: Ctx) => {
      const { dateFrom, dateTo, days } = periodOf(ctx);
      const inRange = (iso: string) => {
        const d = dayOf(iso);
        return d >= dateFrom && d <= dateTo;
      };
      const invoices = db.invoices.filter((i) => !i.voided_at && inRange(i.issued_at));
      const payments = db.payments.filter((p) => inRange(p.received_at));
      const refunds = db.refunds.filter((r) => inRange(r.refunded_at));

      const rows: Row[] = days.map((date) => {
        const inv = invoices.filter((i) => dayOf(i.issued_at) === date);
        const pay = payments.filter((p) => dayOf(p.received_at) === date);
        const ref = refunds.filter((r) => dayOf(r.refunded_at) === date);
        const collected = pay.reduce((s, p) => s + cents(p.amount), 0);
        const refunded = ref.reduce((s, r) => s + cents(r.amount), 0);
        return {
          date,
          invoices: inv.length,
          invoiced: money(inv.reduce((s, i) => s + cents(i.total), 0)),
          discounts: money(inv.reduce((s, i) => s + cents(i.discount_amount), 0)),
          payments: pay.length,
          collected: money(collected),
          refunds: ref.length,
          refunded: money(refunded),
          net_collected: money(collected - refunded),
        };
      });
      const columns = ["date", "invoices", "invoiced", "discounts", "payments", "collected", "refunds", "refunded", "net_collected"];
      if (wantsCsv(ctx)) return csvResponse("revenue", dateFrom, dateTo, rows, columns);

      const byMethod: Record<string, number> = {};
      for (const p of payments) byMethod[p.method] = (byMethod[p.method] ?? 0) + cents(p.amount);
      for (const r of refunds) byMethod[r.method] = (byMethod[r.method] ?? 0) - cents(r.amount);
      const byCategory: Record<string, number> = {};
      for (const i of invoices) for (const l of i.items) byCategory[l.category] = (byCategory[l.category] ?? 0) + cents(l.amount);

      const report: Report<Row> = {
        period: { date_from: dateFrom, date_to: dateTo, timezone: HOSPITAL_TZ },
        currency: CURRENCY,
        rows,
        totals: sumRows(rows, ["invoices", "payments", "refunds"], ["invoiced", "discounts", "collected", "refunded", "net_collected"]),
        by_method: Object.fromEntries(Object.entries(byMethod).map(([k, v]) => [k, money(v)])),
        by_category: Object.fromEntries(Object.entries(byCategory).map(([k, v]) => [k, money(v)])),
      };
      return report;
    },
    { perms: ["reports:financial"] },
  ),

  /* ------------------------------------------------------ appointments */
  route(
    "get",
    "/reports/appointments",
    (ctx: Ctx) => {
      const { dateFrom, dateTo } = periodOf(ctx);
      const appts = db.appointments.filter((a) => a.queue_date >= dateFrom && a.queue_date <= dateTo);
      const doctorIds = new Set(appts.map((a) => a.doctor_id));
      const rows: Row[] = db.staff
        .filter((s) => s.staff_type === "doctor" && (s.is_active || doctorIds.has(s.id)))
        .sort((a, b) => a.full_name.localeCompare(b.full_name))
        .map((s) => {
          const mine = appts.filter((a) => a.doctor_id === s.id);
          const count = (...st: AppointmentStatus[]) => mine.filter((a) => st.includes(a.status)).length;
          return {
            doctor_id: s.id,
            doctor_name: s.full_name,
            total: mine.length,
            walk_ins: mine.filter((a) => a.kind === "walk_in").length,
            completed: count("completed"),
            cancelled: count("cancelled"),
            no_show: count("no_show"),
            open: count("scheduled", "checked_in", "in_consultation"),
          };
        });
      const columns = ["doctor_id", "doctor_name", "total", "walk_ins", "completed", "cancelled", "no_show", "open"];
      if (wantsCsv(ctx)) return csvResponse("appointments", dateFrom, dateTo, rows, columns);
      const report: Report<Row> = {
        period: { date_from: dateFrom, date_to: dateTo, timezone: HOSPITAL_TZ },
        rows,
        totals: sumRows(rows, ["total", "walk_ins", "completed", "cancelled", "no_show", "open"], []),
      };
      return report;
    },
    { perms: ["reports:operational"] },
  ),

  /* ---------------------------------------------------------- patients */
  route(
    "get",
    "/reports/patients",
    (ctx: Ctx) => {
      const { dateFrom, dateTo, days } = periodOf(ctx);
      const registered = db.patients.filter((p) => {
        const d = dayOf(p.created_at);
        return d >= dateFrom && d <= dateTo;
      });
      const rows: Row[] = days.map((date) => {
        const seen = db.appointments.filter((a) => a.queue_date === date && a.status === "completed");
        return {
          date,
          registered: registered.filter((p) => dayOf(p.created_at) === date).length,
          visits: seen.length,
          patients_seen: new Set(seen.map((a) => a.patient_id)).size,
        };
      });
      const columns = ["date", "registered", "visits", "patients_seen"];
      if (wantsCsv(ctx)) return csvResponse("patients", dateFrom, dateTo, rows, columns);
      const bySex: Record<string, number> = {};
      for (const p of registered) bySex[p.sex] = (bySex[p.sex] ?? 0) + 1;
      const totals = sumRows(rows, ["registered", "visits"], []);
      const allSeen = db.appointments.filter((a) => a.queue_date >= dateFrom && a.queue_date <= dateTo && a.status === "completed");
      totals.patients_seen = new Set(allSeen.map((a) => a.patient_id)).size;
      const report: Report<Row> = {
        period: { date_from: dateFrom, date_to: dateTo, timezone: HOSPITAL_TZ },
        rows,
        totals,
        registered_by_sex: bySex,
      };
      return report;
    },
    { perms: ["reports:operational"] },
  ),

  /* ---------------------------------------------------------- pharmacy */
  route("get", "/reports/pharmacy", (ctx: Ctx) => {
    ctx.requireAny("reports:operational", "pharmacy:manage");
    const { dateFrom, dateTo } = periodOf(ctx);
    const inRange = (iso: string) => {
      const d = dayOf(iso);
      return d >= dateFrom && d <= dateTo;
    };
    const moves = db.movements.filter((m) => inRange(m.recorded_at));
    const dispensed = db.dispensations.filter((d) => inRange(d.dispensed_at));
    const rows: Row[] = db.medicines
      .filter((m) => m.is_active || moves.some((x) => x.medicine_id === m.id))
      .sort((a, b) => a.name.localeCompare(b.name) || (a.strength ?? "").localeCompare(b.strength ?? ""))
      .map((m) => {
        const mine = moves.filter((x) => x.medicine_id === m.id);
        const sum = (kind: string) => mine.filter((x) => x.kind === kind).reduce((s, x) => s + x.quantity, 0);
        const value = dispensed
          .flatMap((d) => d.lines)
          .filter((l) => l.medicine_id === m.id)
          .reduce((s, l) => s + cents(l.unit_price) * l.quantity, 0);
        return {
          medicine_id: m.id,
          medicine_name: [m.name, m.strength, m.form].filter(Boolean).join(" "),
          received: sum("received"),
          dispensed: -sum("dispensed"),
          adjusted: sum("adjustment"),
          written_off: -sum("write_off"),
          dispensed_value: money(value),
        };
      });
    const columns = ["medicine_id", "medicine_name", "received", "dispensed", "adjusted", "written_off", "dispensed_value"];
    if (wantsCsv(ctx)) return csvResponse("pharmacy", dateFrom, dateTo, rows, columns);
    const report: Report<Row> = {
      period: { date_from: dateFrom, date_to: dateTo, timezone: HOSPITAL_TZ },
      currency: CURRENCY,
      rows,
      totals: sumRows(rows, ["received", "dispensed", "adjusted", "written_off"], ["dispensed_value"]),
    };
    return report;
  }),

  /* --------------------------------------------------------- dashboard */
  route(
    "get",
    "/dashboard",
    (ctx: Ctx): Dashboard => {
      const t = today();
      const todays = db.appointments.filter((a) => a.queue_date === t);
      const byStatus: Partial<Record<AppointmentStatus, number>> = {};
      for (const a of todays) byStatus[a.status] = (byStatus[a.status] ?? 0) + 1;
      const until = addDays(t, EXPIRY_WARNING_DAYS);

      let moneyFigures: Dashboard["money"] = null;
      if (ctx.can("reports:financial")) {
        const invoiced = db.invoices.filter((i) => !i.voided_at && dayOf(i.issued_at) === t).reduce((s, i) => s + cents(i.total), 0);
        const collected = db.payments.filter((p) => dayOf(p.received_at) === t).reduce((s, p) => s + cents(p.amount), 0);
        const refunded = db.refunds.filter((r) => dayOf(r.refunded_at) === t).reduce((s, r) => s + cents(r.amount), 0);
        const outstanding = db.invoices.reduce((s, i) => s + Math.max(0, invoiceFigures(i).balance), 0);
        moneyFigures = {
          currency: CURRENCY,
          invoiced: money(invoiced),
          collected: money(collected),
          refunded: money(refunded),
          net_collected: money(collected - refunded),
          outstanding: money(outstanding),
        };
      }

      return {
        today: t,
        appointments_by_status: byStatus,
        waiting: byStatus.checked_in ?? 0,
        in_consultation: byStatus.in_consultation ?? 0,
        new_patients: db.patients.filter((p) => dayOf(p.created_at) === t).length,
        low_stock_medicines: db.medicines.filter((m) => m.is_active && stockOf(m.id).usable <= m.reorder_level).length,
        expiring_batches: db.batches.filter((b) => b.quantity_on_hand > 0 && (isExpired(b) || b.expiry_date <= until)).length,
        money: moneyFigures,
      };
    },
    { perms: ["reports:operational"] },
  ),
];
