/** Reports (JSON or CSV) and today's dashboard (guide 3.11). */
import { HttpResponse } from "msw";
import type {
  PayablesReport,
  PayerDuesReport,
  AppointmentStatus,
  AppointmentsReport,
  Dashboard,
  DoctorAppointments,
  DuesReport,
  PatientDuesRow,
  MedicineActivity,
  Money,
  PatientsDay,
  PatientsReport,
  PharmacyReport,
  RevenueDay,
  RevenueReport,
} from "@/api/types";
import { byId, CURRENCY, payablesRows, payerDuesRows, EXPIRY_WARNING_DAYS, invoiceFigures, isExpired, reportPeriod, stockOf } from "../domain";
import { route, type Ctx } from "../lib/http";
import { cents, money } from "../lib/money";
import { addDays, dayOf, daysBetween, HOSPITAL_TZ, today } from "../lib/time";
import { queryDay, queryInt, ValidationFailed } from "../lib/validate";
import { db } from "../store";

function wantsCsv(ctx: Ctx): boolean {
  const f = ctx.query.get("format");
  if (!f || f === "json") return false;
  if (f === "csv") return true;
  throw new ValidationFailed([
    { type: "enum", loc: ["query", "format"], msg: "Input should be 'json' or 'csv'", input: f, ctx: { expected: "'json' or 'csv'" } },
  ]);
}

// Like the backend's CsvDownload: text that a spreadsheet would run as a formula gets a
// leading apostrophe. Numbers and amounts are written as they are, minus signs included.
const FORMULA_START = ["=", "+", "-", "@", "\t", "\r"];

function csvCell(v: unknown, text: boolean) {
  let s = v === null || v === undefined ? "" : String(v);
  if (text && FORMULA_START.some((c) => s.startsWith(c))) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * The report's `rows` as a CSV download. Columns are the row's own key fields (day,
 * doctor or medicine) followed by its figures, as the backend writes them.
 */
function csvResponse<T extends object>(
  name: string,
  from: string,
  to: string,
  rows: readonly T[],
  columns: readonly (keyof T & string)[],
  textColumns: readonly (keyof T & string)[] = [],
  filename = `${name}_${from}_${to}.csv`,
) {
  const text = new Set<string>(textColumns);
  const lines = [columns.join(","), ...rows.map((r) => columns.map((c) => csvCell(r[c], text.has(c))).join(","))];
  return new HttpResponse(`\ufeff${lines.join("\r\n")}\r\n`, {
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

/** Adds up integer figures and money figures over the rows (the backend's `_sum`). */
function sumFigures<K extends string, M extends string>(
  rows: readonly (Record<K, number> & Record<M, Money>)[],
  counts: readonly K[],
  amounts: readonly M[],
): Record<K, number> & Record<M, Money> {
  const out = {} as Record<string, number | Money>;
  for (const k of counts) out[k] = rows.reduce((s, r) => s + r[k], 0);
  for (const k of amounts) out[k] = money(rows.reduce((s, r) => s + cents(r[k]), 0));
  return out as Record<K, number> & Record<M, Money>;
}

const byKey = <T,>(key: (x: T) => string) => (a: T, b: T) => {
  const x = key(a);
  const y = key(b);
  return x < y ? -1 : x > y ? 1 : 0;
};

const REVENUE_COUNTS = ["invoices", "returns", "payments", "refunds", "payer_payments", "payer_refunds", "write_offs", "credit_notes"] as const;
const REVENUE_AMOUNTS = [
  "invoiced",
  "discounts",
  "returned",
  "collected",
  "refunded",
  "net_collected",
  "from_payers",
  "refunded_to_payers",
  "written_off",
  "credited",
] as const;

/** Insurers' and companies' money on one day; reversed payments, refunds and write-offs don't count. */
function payerFigures(day: string) {
  const sum = (rows: { amount: Money }[]) => money(rows.reduce((s, r) => s + cents(r.amount), 0));
  const received = db.payerPayments.filter((p) => !p.reversal && dayOf(p.received_at) === day);
  const refunded = db.claims.flatMap((c) => c.refunds).filter((r) => !r.reversal && dayOf(r.refunded_at) === day);
  const writtenOff = db.claims.flatMap((c) => c.adjustments).filter((a) => a.kind === "written_off" && !a.reversal && dayOf(a.recorded_at) === day);
  return {
    payer_payments: received.length,
    from_payers: sum(received),
    payer_refunds: refunded.length,
    refunded_to_payers: sum(refunded),
    write_offs: writtenOff.length,
    written_off: sum(writtenOff),
  };
}
const APPOINTMENT_COUNTS = ["total", "walk_ins", "completed", "cancelled", "no_show", "open"] as const;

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
      const invoices = db.invoices.filter((i) => !i.void && inRange(i.issued_at));
      const payments = db.payments.filter((p) => inRange(p.received_at));
      const refunds = db.refunds.filter((r) => inRange(r.refunded_at));
      // Not cancelled, on invoices that aren't void (backend `_credits`).
      const credits = db.creditNotes.filter(
        (n) => !n.cancellation && inRange(n.issued_at) && !byId(db.invoices, n.invoice_id)?.void,
      );

      const rows: RevenueDay[] = days.map((day) => {
        const inv = invoices.filter((i) => dayOf(i.issued_at) === day);
        const pay = payments.filter((p) => dayOf(p.received_at) === day);
        const ref = refunds.filter((r) => dayOf(r.refunded_at) === day);
        const collected = pay.reduce((s, p) => s + cents(p.amount), 0);
        const refunded = ref.reduce((s, r) => s + cents(r.amount), 0);
        const cn = credits.filter((n) => dayOf(n.issued_at) === day);
        const rt = db.medicineReturns.filter((r) => dayOf(r.returned_at) === day);
        return {
          day,
          invoices: inv.length,
          invoiced: money(inv.reduce((s, i) => s + cents(i.total), 0)),
          discounts: money(inv.reduce((s, i) => s + cents(i.discount_amount), 0)),
          payments: pay.length,
          collected: money(collected),
          refunds: ref.length,
          refunded: money(refunded),
          net_collected: money(collected - refunded),
          ...payerFigures(day),
          returns: rt.length,
          returned: money(rt.reduce((s, r) => s + cents(r.amount), 0)),
          credit_notes: cn.length,
          credited: money(cn.reduce((s, n) => s + cents(n.amount), 0)),
        };
      });
      const columns = [
        "day",
        "invoices",
        "invoiced",
        "discounts",
        "returns",
        "returned",
        "payments",
        "collected",
        "refunds",
        "refunded",
        "net_collected",
        "payer_payments",
        "from_payers",
        "write_offs",
        "written_off",
        "credit_notes",
        "credited",
      ] as const;
      if (wantsCsv(ctx)) return csvResponse("revenue", dateFrom, dateTo, rows, columns);

      const collectedBy: Record<string, number> = {};
      const refundedBy: Record<string, number> = {};
      for (const p of payments) collectedBy[p.method] = (collectedBy[p.method] ?? 0) + cents(p.amount);
      for (const r of refunds) refundedBy[r.method] = (refundedBy[r.method] ?? 0) + cents(r.amount);
      const methods = [...new Set([...Object.keys(collectedBy), ...Object.keys(refundedBy)])].sort();
      // Line amounts, before invoice discounts; medicine lines are one category, "medicines".
      const billedBy: Record<string, number> = {};
      for (const i of invoices) for (const l of i.items) billedBy[l.category] = (billedBy[l.category] ?? 0) + cents(l.amount);

      const report: RevenueReport = {
        period: { date_from: dateFrom, date_to: dateTo, timezone: HOSPITAL_TZ },
        currency: CURRENCY,
        rows,
        totals: sumFigures(rows, REVENUE_COUNTS, REVENUE_AMOUNTS),
        by_method: methods.map((method) => {
          const c = collectedBy[method] ?? 0;
          const r = refundedBy[method] ?? 0;
          return { method, collected: money(c), refunded: money(r), net_collected: money(c - r) };
        }),
        by_category: Object.keys(billedBy)
          .sort()
          .map((category) => ({ category, billed: money(billedBy[category]) })),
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
      // Only doctors with appointments in the period, by name then employee number.
      const rows: DoctorAppointments[] = db.staff
        .filter((s) => doctorIds.has(s.id))
        .sort(byKey((s) => `${s.full_name.toLowerCase()}\u0000${s.employee_number}`))
        .map((s) => {
          const mine = appts.filter((a) => a.doctor_id === s.id);
          const count = (...st: AppointmentStatus[]) => mine.filter((a) => st.includes(a.status)).length;
          return {
            doctor_id: s.id,
            employee_number: s.employee_number,
            doctor_name: s.full_name,
            total: mine.length,
            walk_ins: mine.filter((a) => a.kind === "walk_in").length,
            completed: count("completed"),
            cancelled: count("cancelled"),
            no_show: count("no_show"),
            open: count("scheduled", "checked_in", "in_consultation"),
          };
        });
      const columns = ["doctor_id", "employee_number", "doctor_name", ...APPOINTMENT_COUNTS] as const;
      if (wantsCsv(ctx)) {
        return csvResponse("appointments", dateFrom, dateTo, rows, columns, ["employee_number", "doctor_name"]);
      }
      const report: AppointmentsReport = {
        period: { date_from: dateFrom, date_to: dateTo, timezone: HOSPITAL_TZ },
        rows,
        totals: sumFigures(rows, APPOINTMENT_COUNTS, []),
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
      const rows: PatientsDay[] = days.map((day) => {
        const seen = db.appointments.filter((a) => a.queue_date === day && a.status === "completed");
        return {
          day,
          registered: registered.filter((p) => dayOf(p.created_at) === day).length,
          visits: seen.length,
          patients_seen: new Set(seen.map((a) => a.patient_id)).size,
        };
      });
      const columns = ["day", "registered", "visits", "patients_seen"] as const;
      if (wantsCsv(ctx)) return csvResponse("patients", dateFrom, dateTo, rows, columns);
      const bySex: Record<string, number> = {};
      for (const p of registered) bySex[p.sex] = (bySex[p.sex] ?? 0) + 1;
      // A patient seen on several days counts once over the period.
      const allSeen = db.appointments.filter((a) => a.queue_date >= dateFrom && a.queue_date <= dateTo && a.status === "completed");
      const report: PatientsReport = {
        period: { date_from: dateFrom, date_to: dateTo, timezone: HOSPITAL_TZ },
        rows,
        totals: { ...sumFigures(rows, ["registered", "visits"], []), patients_seen: new Set(allSeen.map((a) => a.patient_id)).size },
        registered_by_sex: Object.keys(bySex)
          .sort()
          .map((key) => ({ key, count: bySex[key] })),
      };
      return report;
    },
    { perms: ["reports:operational"] },
  ),

  /* -------------------------------------------------------------- dues */
  route("get", "/reports/payables", (ctx: Ctx) => {
    ctx.requireAny("purchasing:bill", "purchasing:pay", "reports:financial");
    const asOf = today();
    const rows = payablesRows(asOf);
    const columns = [
      "supplier_id", "name", "phone", "open_invoices", "oldest_due_date", "balance",
      "not_due", "overdue_1_30", "overdue_31_60", "overdue_61_90", "overdue_over_90",
    ] as const;
    if (wantsCsv(ctx)) return csvResponse("payables", asOf, asOf, rows, columns, ["name", "phone"], `payables_${asOf}.csv`);
    const report: PayablesReport = {
      as_of: asOf,
      timezone: HOSPITAL_TZ,
      currency: CURRENCY,
      rows,
      totals: {
        ...sumFigures(rows, ["open_invoices"], ["balance", "not_due", "overdue_1_30", "overdue_31_60", "overdue_61_90", "overdue_over_90"]),
        suppliers: rows.length,
      },
    };
    return report;
  }),

  route("get", "/reports/payer-dues", (ctx: Ctx) => {
    ctx.requireAny("claims:settle", "reports:financial");
    const asOf = today();
    const rows = payerDuesRows(asOf);
    const columns = [
      "payer_id", "name", "kind", "oldest_claim_date", "open_claims", "outstanding", "current", "days_31_60", "days_61_90", "over_90",
    ] as const;
    if (wantsCsv(ctx)) return csvResponse("payer_dues", asOf, asOf, rows, columns, ["name"], `payer_dues_${asOf}.csv`);
    const report: PayerDuesReport = {
      as_of: asOf,
      timezone: HOSPITAL_TZ,
      currency: CURRENCY,
      rows,
      totals: {
        ...sumFigures(rows, ["open_claims"], ["outstanding", "current", "days_31_60", "days_61_90", "over_90"]),
        payers: rows.length,
      },
    };
    return report;
  }),

  route("get", "/reports/dues", (ctx: Ctx) => {
    ctx.requireAny("billing:read", "reports:financial");
    const minDays = queryInt(ctx.query, "min_days", 0, 0, 3650);
    const sort = ctx.query.get("sort") ?? "amount";
    if (sort !== "amount" && sort !== "oldest") {
      throw new ValidationFailed([
        { type: "literal_error", loc: ["query", "sort"], msg: "Input should be 'amount' or 'oldest'", input: sort, ctx: { expected: "'amount' or 'oldest'" } },
      ]);
    }
    const asOf = today();
    const byPatient = new Map<string, { day: string; balance: number }[]>();
    for (const inv of db.invoices) {
      if (inv.void) continue;
      const balance = invoiceFigures(inv).balance;
      if (balance <= 0) continue;
      byPatient.set(inv.patient_id, [...(byPatient.get(inv.patient_id) ?? []), { day: dayOf(inv.issued_at), balance }]);
    }
    const rows: PatientDuesRow[] = [];
    for (const [patientId, open] of byPatient) {
      const p = byId(db.patients, patientId);
      if (!p) continue;
      const oldest = open.reduce((m, o) => (o.day < m ? o.day : m), open[0].day);
      if (daysBetween(oldest, asOf) < minDays) continue;
      const aged = (low: number, high = Infinity) =>
        money(open.filter((o) => daysBetween(o.day, asOf) >= low && daysBetween(o.day, asOf) <= high).reduce((s, o) => s + o.balance, 0));
      rows.push({
        patient_id: p.id,
        patient_number: p.patient_number,
        full_name: p.full_name,
        phone: p.phone,
        oldest_invoice_date: oldest,
        days_outstanding: daysBetween(oldest, asOf),
        open_invoices: open.length,
        outstanding: money(open.reduce((s, o) => s + o.balance, 0)),
        current: aged(0, 30),
        days_31_60: aged(31, 60),
        days_61_90: aged(61, 90),
        over_90: aged(91),
      });
    }
    const byAmount = (a: PatientDuesRow, b: PatientDuesRow) => cents(b.outstanding) - cents(a.outstanding);
    const byOldest = (a: PatientDuesRow, b: PatientDuesRow) => a.oldest_invoice_date.localeCompare(b.oldest_invoice_date);
    rows.sort((a, b) =>
      (sort === "oldest" ? byOldest(a, b) || byAmount(a, b) : byAmount(a, b) || byOldest(a, b)) ||
      a.patient_number.localeCompare(b.patient_number),
    );
    const columns = [
      "patient_id", "patient_number", "full_name", "phone", "oldest_invoice_date", "days_outstanding",
      "open_invoices", "outstanding", "current", "days_31_60", "days_61_90", "over_90",
    ] as const;
    if (wantsCsv(ctx)) return csvResponse("dues", asOf, asOf, rows, columns, ["patient_number", "full_name", "phone"], `dues_${asOf}.csv`);
    const report: DuesReport = {
      as_of: asOf,
      timezone: HOSPITAL_TZ,
      currency: CURRENCY,
      rows,
      totals: {
        ...sumFigures(rows, ["open_invoices"], ["outstanding", "current", "days_31_60", "days_61_90", "over_90"]),
        patients: rows.length,
      },
    };
    return report;
  }),

  /* ---------------------------------------------------------- pharmacy */
  route("get", "/reports/pharmacy", (ctx: Ctx) => {
    ctx.requireAny("reports:operational", "pharmacy:manage");
    const { dateFrom, dateTo } = periodOf(ctx);
    const inRange = (iso: string) => {
      const d = dayOf(iso);
      return d >= dateFrom && d <= dateTo;
    };
    const moves = db.movements.filter((m) => inRange(m.recorded_at));
    // Billed for what was dispensed: medicine lines of invoices issued in the period, not void.
    const valueOf: Record<string, number> = {};
    for (const i of db.invoices) {
      if (i.void || !inRange(i.issued_at)) continue;
      for (const l of i.items) if (l.medicine_id) valueOf[l.medicine_id] = (valueOf[l.medicine_id] ?? 0) + cents(l.amount);
    }
    const moved = new Set(moves.map((m) => m.medicine_id));
    // Medicines with any stock movement in the period, by name, form and strength.
    const rows: MedicineActivity[] = db.medicines
      .filter((m) => moved.has(m.id))
      .sort(byKey((m) => `${m.name.toLowerCase()}\u0000${m.form}\u0000${m.strength ?? ""}`))
      .map((m) => {
        const mine = moves.filter((x) => x.medicine_id === m.id);
        const sum = (kind: string) => mine.filter((x) => x.kind === kind).reduce((s, x) => s + x.quantity, 0);
        return {
          medicine_id: m.id,
          name: m.name,
          strength: m.strength ?? "",
          form: m.form,
          received: sum("received"),
          dispensed: -sum("dispensed"),
          returned: sum("returned"),
          adjusted: sum("adjustment"),
          written_off: -sum("write_off"),
          returned_to_supplier: -sum("supplier_return"),
          dispensed_value: money(valueOf[m.id] ?? 0),
        };
      });
    const columns = [
      "medicine_id",
      "name",
      "strength",
      "form",
      "received",
      "dispensed",
      "returned",
      "adjusted",
      "written_off",
      "returned_to_supplier",
      "dispensed_value",
    ] as const;
    if (wantsCsv(ctx)) return csvResponse("pharmacy", dateFrom, dateTo, rows, columns, ["name", "strength"]);
    const handovers = db.dispensations.filter((d) => inRange(d.dispensed_at));
    const report: PharmacyReport = {
      period: { date_from: dateFrom, date_to: dateTo, timezone: HOSPITAL_TZ },
      currency: CURRENCY,
      rows,
      totals: {
        dispensations: handovers.length,
        patients_served: new Set(handovers.map((d) => byId(db.invoices, d.invoice_id)?.patient_id)).size,
        dispensed_value: money(Object.values(valueOf).reduce((s, v) => s + v, 0)),
      },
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
        // Today's RevenueFigures, as the revenue report counts them (no currency, no outstanding).
        const invoices = db.invoices.filter((i) => !i.void && dayOf(i.issued_at) === t);
        const payments = db.payments.filter((p) => dayOf(p.received_at) === t);
        const refunds = db.refunds.filter((r) => dayOf(r.refunded_at) === t);
        const collected = payments.reduce((s, p) => s + cents(p.amount), 0);
        const refunded = refunds.reduce((s, r) => s + cents(r.amount), 0);
        const credits = db.creditNotes.filter(
          (n) => !n.cancellation && dayOf(n.issued_at) === t && !byId(db.invoices, n.invoice_id)?.void,
        );
        const returns = db.medicineReturns.filter((r) => dayOf(r.returned_at) === t);
        moneyFigures = {
          invoices: invoices.length,
          invoiced: money(invoices.reduce((s, i) => s + cents(i.total), 0)),
          discounts: money(invoices.reduce((s, i) => s + cents(i.discount_amount), 0)),
          payments: payments.length,
          collected: money(collected),
          refunds: refunds.length,
          refunded: money(refunded),
          net_collected: money(collected - refunded),
          ...payerFigures(t),
          returns: returns.length,
          returned: money(returns.reduce((s, r) => s + cents(r.amount), 0)),
          credit_notes: credits.length,
          credited: money(credits.reduce((s, n) => s + cents(n.amount), 0)),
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
