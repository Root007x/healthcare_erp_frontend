/**
 * Business rules shared by the seed and the handlers: permissions, numbering, the audit
 * log, appointment slots, invoice arithmetic (guide 7.5), stock and dispensing (FEFO).
 */
import type {
  AppointmentEvent,
  ConsultationVersion,
  AppointmentEventType,
  ClaimStatus,
  Day,
  InvoiceStatus,
  LabAgeUnit,
  LabParameter,
  LabRange,
  LabValue,
  Money,
  PaymentMethod,
  PersonRef,
  SafetyWarning,
  ServiceCategory,
  Sex,
  Uuid,
} from "@/api/types";
import { badRequest, conflict, notFound } from "./lib/errors";
import { cents, MAX_MONEY_CENTS, money } from "./lib/money";
import { randomHex, uuid } from "./lib/random";
import { at, addDays, dayOf, daysBetween, iso, minutesOf, today, weekdayOf } from "./lib/time";
import {
  db,
  type AdmissionRow,
  type AppointmentRow,
  type BatchRow,
  type CashShiftRow,
  type ClaimRow,
  type DispensationRow,
  type InvoiceLineRow,
  type InvoiceRow,
  type MedicationOrderRow,
  type MedicineRow,
  type MovementRow,
  type PatientRow,
  type PaymentRow,
  type PrescriptionRow,
  type ReferralRow,
  type SupplierReturnRow,
  type RefundRow,
  type StaffRow,
  type UserRow,
} from "./store";

export const CURRENCY = "BDT";
export const BOOKING_DAYS_AHEAD = 60;
export const EXPIRY_WARNING_DAYS = 90;

/* ------------------------------------------------------------ lookups */

export function byId<T extends { id: Uuid }>(rows: T[], id: string | undefined | null): T | undefined {
  if (!id) return undefined;
  return rows.find((r) => r.id === id);
}

export function mustFind<T extends { id: Uuid }>(rows: T[], id: string | undefined, detail: string): T {
  const row = byId(rows, id);
  if (!row) throw notFound(detail);
  return row;
}

export function personRef(user: UserRow): PersonRef {
  return { id: user.id, full_name: user.full_name, email: user.email };
}

export function userRef(id: Uuid | null | undefined): PersonRef | null {
  const u = byId(db.users, id);
  return u ? personRef(u) : null;
}

/* -------------------------------------------------------- permissions */

export function permissionsOf(user: UserRow): Set<string> {
  const roles = db.roles.filter((r) => user.role_ids.includes(r.id));
  if (roles.some((r) => r.is_system)) return new Set(db.permissions.map((p) => p.code));
  return new Set(roles.flatMap((r) => r.permissions));
}

/** Permissions in `needed` that `held` lacks, sorted. */
export function missing(held: Set<string>, needed: Iterable<string>): string[] {
  return [...new Set(needed)].filter((p) => !held.has(p)).sort();
}

export function escalationMessage(missingCodes: string[]) {
  return `You can only grant or manage permissions you have yourself. Missing: ${missingCodes.join(", ")}`;
}

/** The staff record linked to an account, if any. */
export function linkedStaff(userId: Uuid): StaffRow | undefined {
  return db.staff.find((s) => s.user_id === userId);
}

/** The active doctor record this account acts as, if any (guide 2). */
export function actingDoctorId(userId: Uuid): Uuid | null {
  const s = linkedStaff(userId);
  return s && s.is_active && s.staff_type === "doctor" ? s.id : null;
}

/* ------------------------------------------------------------ numbers */

const pad = (n: number) => String(n).padStart(6, "0");

export function nextNumber(kind: keyof typeof db.counters): string {
  db.counters[kind] += 1;
  const n = pad(db.counters[kind]);
  switch (kind) {
    case "patient":
      return `P-${n}`;
    case "employee":
      return `EMP-${n}`;
    case "invoice":
      return `INV-${n}`;
    case "receipt":
      return `RCPT-${n}`;
    case "refund":
      return `RF-${n}`;
    case "creditNote":
      return `CN-${n}`;
    case "medicineReturn":
      return `RT-${n}`;
    case "purchaseOrder":
      return `PO-${n}`;
    case "delivery":
      return `DL-${n}`;
    case "supplierInvoice":
      return `SINV-${n}`;
    case "supplierPayment":
      return `SPAY-${n}`;
    case "supplierReturn":
      return `SRET-${n}`;
    case "certificate":
      return `CERT-${n}`;
    case "referralLetter":
      return `REF-${n}`;
    case "shift":
      return `SHIFT-${n}`;
    case "birth":
      return `BIRTH-${n}`;
    case "death":
      return `DEATH-${n}`;
    case "labOrder":
      return `LAB-${n}`;
    case "imagingOrder":
      return `IMG-${n}`;
    case "admission":
      return `ADM-${n}`;
    case "deposit":
      return `DEP-${n}`;
    case "depositRefund":
      return `DR-${n}`;
    case "payout":
      return `PAYOUT-${n}`;
    case "claim":
      return `CLM-${n}`;
    case "payerPayment":
      return `PRCPT-${n}`;
    case "payerRefund":
      return `PRFND-${n}`;
  }
}

/** The live death record of a patient, if one stands (at most one does). */
export function deathOf(patientId: Uuid) {
  return db.deaths.find((d) => d.patient_id === patientId && !d.cancellation);
}

/** The patient's current stay, if they are in hospital now (at most one). */
export function openAdmissionOf(patientId: Uuid): AdmissionRow | undefined {
  return db.admissions.find((a) => a.patient_id === patientId && a.status === "admitted");
}

/** The stay whose patient is in this bed now. */
export function occupantOf(bedId: Uuid): AdmissionRow | undefined {
  return db.admissions.find((a) => a.stays.some((s) => s.bed_id === bedId && !s.ended_at));
}

/**
 * Days each bed is charged for (backend `BedDays`): hospital calendar days, the day of a
 * move on the new bed and the last day not counted; a stay under a day is one day.
 */
export function bedDays(a: AdmissionRow, untilIso: string): { bed_id: Uuid; days: number }[] {
  const days = new Map<Uuid, number>();
  for (const s of a.stays) {
    days.set(s.bed_id, (days.get(s.bed_id) ?? 0) + daysBetween(dayOf(s.started_at), dayOf(s.ended_at ?? untilIso)));
  }
  if (a.stays.length && [...days.values()].every((n) => n === 0)) days.set(a.stays.at(-1)!.bed_id, 1);
  return [...days].filter(([, n]) => n > 0).map(([bed_id, n]) => ({ bed_id, days: n }));
}

/**
 * A stay's money in cents (backend `AdmissionRepository`): `deposit` payments on its
 * invoices use the deposit, and their refunds go back to it.
 */
export function stayMoney(a: AdmissionRow) {
  const invoices = db.invoices
    .filter((i) => i.admission_id === a.id)
    .sort((x, y) => x.issued_at.localeCompare(y.issued_at) || x.id.localeCompare(y.id));
  const live = invoices.filter((i) => !i.void).map((i) => ({ i, f: invoiceFigures(i) }));
  const ids = new Set(invoices.map((i) => i.id));
  const sum = (rows: { amount: Money }[]) => rows.reduce((s, r) => s + cents(r.amount), 0);
  const deposited = sum(a.deposits);
  const used = db.payments
    .filter((p) => p.method === "deposit" && ids.has(p.invoice_id))
    .reduce((s, p) => s + cents(p.amount) - paymentRefunded(p), 0);
  const refunded = sum(a.deposit_refunds);
  return {
    invoices,
    /** Not void and still owed, oldest first. */
    open: live.filter(({ f }) => f.balance > 0),
    billed: live.reduce((s, { i }) => s + cents(i.total), 0),
    covered: live.reduce((s, { f }) => s + f.covered, 0),
    credited: live.reduce((s, { f }) => s + f.credited, 0),
    due: live.reduce((s, { f }) => s + Math.max(0, f.balance), 0),
    deposited,
    used,
    refunded,
    balance: deposited - used - refunded,
  };
}

/** No new visits, walk-ins, check-ins or moved bookings once a death is recorded (400). */
export function requireAlive(patientId: Uuid) {
  if (deathOf(patientId)) throw badRequest("This patient's death is recorded");
}

/* --------------------------------------------------------------- audit */

export interface AuditInput {
  actor: PersonRef | null;
  action: string;
  resource_type?: string | null;
  resource_id?: string | null;
  patient_id?: Uuid | null;
  details?: Record<string, unknown> | null;
  request_id?: string | null;
  at?: number;
}

export function audit(e: AuditInput) {
  db.audit.push({
    id: uuid(),
    at: iso(e.at ?? Date.now()),
    actor: e.actor,
    action: e.action,
    resource_type: e.resource_type ?? null,
    resource_id: e.resource_id ?? null,
    patient_id: e.patient_id ?? null,
    details: e.details ?? null,
    request_id: e.request_id ?? randomHex(16),
    ip: "127.0.0.1",
  });
}

/* --------------------------------------------------------- appointments */

export function addEvent(
  appt: AppointmentRow,
  type: AppointmentEventType,
  actor: PersonRef | null,
  atMs: number,
  note: string | null = null,
  extra: Partial<Pick<AppointmentEvent, "from_start_at" | "to_start_at">> = {},
) {
  appt.events.push({
    event: type,
    at: iso(atMs),
    actor,
    note,
    from_start_at: extra.from_start_at ?? null,
    to_start_at: extra.to_start_at ?? null,
  });
}

export function nextQueueNumber(doctorId: Uuid, day: string): number {
  const used = db.appointments
    .filter((a) => a.doctor_id === doctorId && a.queue_date === day && a.queue_number !== null)
    .map((a) => a.queue_number as number);
  return used.length ? Math.max(...used) + 1 : 1;
}

export function leaveOn(doctorId: Uuid, day: string) {
  return db.leaves.find((l) => l.doctor_id === doctorId && l.start_date <= day && l.end_date >= day);
}

export interface RawSlot {
  start: number;
  end: number;
  department_id: Uuid;
}

/** Every slot of the weekly schedule on a day, ignoring bookings and leave. */
export function scheduleSlots(doctorId: Uuid, day: string, departmentId?: Uuid): RawSlot[] {
  const wd = weekdayOf(day);
  const out: RawSlot[] = [];
  for (const b of db.schedule) {
    if (b.doctor_id !== doctorId || b.weekday !== wd) continue;
    if (departmentId && b.department_id !== departmentId) continue;
    const endMin = minutesOf(b.end_time);
    for (let m = minutesOf(b.start_time); m + b.slot_minutes <= endMin; m += b.slot_minutes) {
      const start = at(day, `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
      out.push({ start, end: start + b.slot_minutes * 60_000, department_id: b.department_id });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Appointments that hold time (not cancelled, not no-show). */
export function holdsTime(a: AppointmentRow) {
  return a.status !== "cancelled" && a.status !== "no_show" && a.start_at !== null;
}

function overlaps(a: AppointmentRow, start: number, end: number) {
  if (!a.start_at || !a.end_at) return false;
  return Date.parse(a.start_at) < end && Date.parse(a.end_at) > start;
}

/** Free slots: the weekly schedule minus leave, bookings and times already past. */
export function freeSlots(doctorId: Uuid, day: string, departmentId?: Uuid, ignoreAppointmentId?: Uuid): RawSlot[] {
  if (leaveOn(doctorId, day)) return [];
  const now = Date.now();
  const booked = db.appointments.filter(
    (a) => a.doctor_id === doctorId && a.queue_date === day && holdsTime(a) && a.id !== ignoreAppointmentId,
  );
  return scheduleSlots(doctorId, day, departmentId).filter(
    (s) => s.start > now && !booked.some((a) => overlaps(a, s.start, s.end)),
  );
}

/** Checks a requested start time against the schedule; returns the slot or throws 400/409. */
export function claimSlot(
  doctor: StaffRow,
  patientId: Uuid,
  startMs: number,
  departmentId: Uuid | undefined,
  ignoreAppointmentId?: Uuid,
): RawSlot {
  const day = dayOf(startMs);
  if (startMs <= Date.now()) throw badRequest("Appointments can't start in the past");
  if (daysBetween(today(), day) > BOOKING_DAYS_AHEAD) {
    throw badRequest(`Appointments can be booked at most ${BOOKING_DAYS_AHEAD} days ahead`);
  }
  const slot = scheduleSlots(doctor.id, day, departmentId).find((s) => s.start === startMs);
  if (!slot) throw conflict("That time isn't one of the doctor's free slots any more. Pick another slot.");
  if (leaveOn(doctor.id, day)) throw conflict("The doctor is on leave that day. Pick another day.");
  const taken = db.appointments.some(
    (a) => a.id !== ignoreAppointmentId && a.doctor_id === doctor.id && holdsTime(a) && overlaps(a, slot.start, slot.end),
  );
  if (taken) throw conflict("That slot was just taken. Pick another slot.");
  const clash = db.appointments.find(
    (a) => a.id !== ignoreAppointmentId && a.patient_id === patientId && holdsTime(a) && overlaps(a, slot.start, slot.end),
  );
  if (clash) {
    const other = byId(db.staff, clash.doctor_id);
    throw conflict(`The patient already has an appointment at that time (with ${other?.full_name ?? "another doctor"})`);
  }
  return slot;
}

/* -------------------------------------------------------------- billing */

export function paymentRefunded(p: PaymentRow): number {
  return db.refunds.filter((r) => r.payment_id === p.id).reduce((s, r) => s + cents(r.amount), 0);
}

export interface InvoiceFigures {
  paid: number;
  refunded: number;
  net: number;
  /** Medicines given back, credit notes and claims on payers, in cents. */
  returned: number;
  credited: number;
  covered: number;
  payer_due: number;
  balance: number;
  status: InvoiceStatus;
}

/**
 * Guide 7.5: status and balance are calculated, never stored.
 * balance = total - returned - credited - covered - (paid - refunded).
 * `covered` is what insurers and companies were billed, `payer_due` what they still owe of it.
 */
export function invoiceFigures(inv: InvoiceRow): InvoiceFigures {
  const payments = db.payments.filter((p) => p.invoice_id === inv.id);
  const paid = payments.reduce((s, p) => s + cents(p.amount), 0);
  const refunded = payments.reduce((s, p) => s + paymentRefunded(p), 0);
  const net = paid - refunded;
  const returned = returnedOn(inv.id);
  const credited = creditedOn(inv.id);
  const claims = db.claims.filter((c) => c.invoice_id === inv.id).map(claimFigures);
  const covered = claims.reduce((s, c) => s + c.covered, 0);
  const payer_due = claims.reduce((s, c) => s + c.outstanding, 0);
  const total = cents(inv.total);
  const base = { paid, refunded, net, returned, credited, covered, payer_due };
  if (inv.void) return { ...base, balance: 0, status: "void" };
  const balance = total - returned - credited - covered - net;
  const status: InvoiceStatus =
    balance <= 0
      ? payer_due > 0
        ? "awaiting_payer"
        : "paid"
      : net > 0 || claims.some((c) => c.received > 0)
        ? "partially_paid"
        : "unpaid";
  return { ...base, balance, status };
}

/** The doctor's part of a line in cents, fixed when the invoice is issued: the service's percent, lowered in proportion to the discount. */
function doctorShareOf(l: NewLine, subtotal: number, discount: number) {
  const s = byId(db.services, l.service_id);
  if (!s?.doctor_id || !s.doctor_share_percent || cents(s.doctor_share_percent) === 0) return { doctor_id: null, doctor_share: null };
  const amount = BigInt(cents(l.unit_price) * l.quantity);
  const share = subtotal > 0 ? (amount * BigInt(cents(s.doctor_share_percent)) * BigInt(subtotal - discount)) / (10_000n * BigInt(subtotal)) : 0n;
  return { doctor_id: s.doctor_id, doctor_share: money(Number(share)) };
}

export interface NewLine {
  service_id: Uuid | null;
  medicine_id: Uuid | null;
  description: string;
  quantity: number;
  unit_price: Money;
  category: ServiceCategory | "medicines";
}

export function createInvoice(input: {
  patient_id: Uuid;
  appointment_id: Uuid | null;
  lines: NewLine[];
  discount_cents?: number;
  discount_reason?: string | null;
  issued_by: PersonRef;
  at: number;
  dispensation_id?: Uuid | null;
  admission_id?: Uuid | null;
}): InvoiceRow {
  const subtotal = input.lines.reduce((s, l) => s + cents(l.unit_price) * l.quantity, 0);
  const discount = input.discount_cents ?? 0;
  const items: InvoiceLineRow[] = input.lines.map((l, position) => ({
    id: uuid(),
    position,
    service_id: l.service_id,
    medicine_id: l.medicine_id,
    description: l.description,
    quantity: l.quantity,
    unit_price: l.unit_price,
    amount: money(cents(l.unit_price) * l.quantity),
    category: l.category,
    ...doctorShareOf(l, subtotal, discount),
  }));
  const inv: InvoiceRow = {
    id: uuid(),
    number: nextNumber("invoice"),
    patient_id: input.patient_id,
    appointment_id: input.appointment_id,
    // Issued while the patient is in hospital: it belongs to the stay (guide 3.15).
    admission_id: input.admission_id ?? openAdmissionOf(input.patient_id)?.id ?? null,
    dispensation_id: input.dispensation_id ?? null,
    items,
    subtotal: money(subtotal),
    discount_amount: money(discount),
    discount_reason: discount > 0 ? (input.discount_reason ?? null) : null,
    total: money(subtotal - discount),
    currency: CURRENCY,
    issued_by: input.issued_by,
    issued_at: iso(input.at),
    void: null,
  };
  db.invoices.push(inv);
  return inv;
}

export function recordPayment(
  inv: InvoiceRow,
  amountCents: number,
  method: PaymentMethod,
  reference: string | null,
  by: PersonRef,
  atMs: number,
  cashShiftId: Uuid | null = null,
): PaymentRow {
  const p: PaymentRow = {
    id: uuid(),
    receipt_number: nextNumber("receipt"),
    invoice_id: inv.id,
    amount: money(amountCents),
    method,
    reference,
    cash_shift_id: cashShiftId,
    received_by: by,
    received_at: iso(atMs),
  };
  db.payments.push(p);
  return p;
}

export function recordRefund(
  p: PaymentRow,
  amountCents: number,
  method: PaymentMethod,
  reason: string,
  by: PersonRef,
  atMs: number,
  cashShiftId: Uuid | null = null,
  creditNoteId: Uuid | null = null,
  medicineReturnId: Uuid | null = null,
): RefundRow {
  const r: RefundRow = {
    id: uuid(),
    number: nextNumber("refund"),
    payment_id: p.id,
    amount: money(amountCents),
    method,
    reason,
    cash_shift_id: cashShiftId,
    credit_note_id: creditNoteId,
    medicine_return_id: medicineReturnId,
    refunded_by: by,
    refunded_at: iso(atMs),
  };
  db.refunds.push(r);
  return r;
}

/* ---------------------------------------------------------- credit notes */

/** Taken off the invoice by credit notes that aren't cancelled, in cents. */
export function creditedOn(invoiceId: Uuid): number {
  return db.creditNotes
    .filter((n) => n.invoice_id === invoiceId && !n.cancellation)
    .reduce((s, n) => s + cents(n.amount), 0);
}

/** Credited on one line (not cancelled), in cents. */
export function creditedOnLine(lineId: Uuid): number {
  return db.creditNotes
    .filter((n) => n.invoice_item_id === lineId && !n.cancellation)
    .reduce((s, n) => s + cents(n.amount), 0);
}

/* ------------------------------------------ claims on insurers, companies */

/** How to make a covered invoice the patient's again, for what can't be done meanwhile. */
export const UNDO_COVER =
  "hand the claim back to the patient first (refund the payer if it paid, or reverse its payment if that never arrived; take back a write-off before that)";

/** What became of a claim, in cents (backend `PayerClaim`'s calculated columns). */
export function claimFigures(c: ClaimRow) {
  const sum = (rows: { amount: Money; reversal: unknown }[]) => rows.filter((r) => !r.reversal).reduce((s, r) => s + cents(r.amount), 0);
  const handed_back = sum(c.adjustments.filter((a) => a.kind === "back_to_patient"));
  const written_off = sum(c.adjustments.filter((a) => a.kind === "written_off"));
  const refunded = sum(c.refunds);
  let paid = 0;
  for (const p of db.payerPayments) if (!p.reversal) for (const l of p.lines) if (l.claim_id === c.id) paid += cents(l.amount);
  const received = paid - refunded;
  const covered = cents(c.amount) - handed_back;
  const outstanding = covered - written_off - received;
  const status: ClaimStatus = covered <= 0 ? "handed_back" : outstanding > 0 ? "open" : "settled";
  return { handed_back, written_off, refunded, received, covered, outstanding, status };
}

/** What one payer covers of an invoice now, in cents. */
export const coveredBy = (invoiceId: Uuid, payerId: Uuid) =>
  db.claims.filter((c) => c.invoice_id === invoiceId && c.payer_id === payerId).reduce((s, c) => s + claimFigures(c).covered, 0);

/** The policy's share of the bill in cents, half a paisa rounded up. */
export function policyShare(inv: InvoiceRow, percent: string): number {
  const bill = cents(inv.total) - returnedOn(inv.id) - creditedOn(inv.id);
  return Math.floor((bill * cents(percent) + 5000) / 10_000);
}

/** Insurers and companies with something outstanding, by how long ago the claims were made. */
export function payerDuesRows(asOf: string = today()) {
  return db.payers
    .map((payer) => {
      const open = db.claims
        .filter((c) => c.payer_id === payer.id)
        .map((c) => ({ day: dayOf(c.claimed_at), due: claimFigures(c).outstanding }))
        .filter((c) => c.due > 0);
      const aged = (from: number, to: number) =>
        open.filter((c) => daysBetween(c.day, asOf) >= from && daysBetween(c.day, asOf) <= to).reduce((s, c) => s + c.due, 0);
      return {
        payer_id: payer.id,
        name: payer.name,
        kind: payer.kind,
        oldest_claim_date: open.map((c) => c.day).sort()[0] ?? "",
        open_claims: open.length,
        due: open.reduce((s, c) => s + c.due, 0),
        current: money(aged(0, 30)),
        days_31_60: money(aged(31, 60)),
        days_61_90: money(aged(61, 90)),
        over_90: money(aged(91, Infinity)),
      };
    })
    .filter((r) => r.due > 0)
    .sort((a, b) => b.due - a.due || a.name.localeCompare(b.name))
    .map(({ due, ...r }) => ({ ...r, outstanding: money(due) }));
}

/* ------------------------------------------------- doctors' fee shares */

/**
 * What a line's doctor is owed of it now, in cents (backend `doctor_payout.py`): the
 * share fixed at issue, lowered by credit notes on the line and, in proportion, by what
 * was taken off the bill as a whole or written off for a payer.
 */
export function payableShare(inv: InvoiceRow, line: InvoiceLineRow): number {
  if (!line.doctor_share) return 0;
  const notes = db.creditNotes.filter((n) => n.invoice_id === inv.id && !n.cancellation);
  const onLines = notes.filter((n) => n.invoice_item_id).reduce((s, n) => s + cents(n.amount), 0);
  const total = cents(inv.total);
  const full = BigInt(cents(line.amount)) * BigInt(total);
  const left = full - BigInt(creditedOnLine(line.id)) * BigInt(cents(inv.subtotal));
  const linesLeft = total - onLines;
  const writtenOff = db.claims.filter((c) => c.invoice_id === inv.id).reduce((s, c) => s + claimFigures(c).written_off, 0);
  const collected = total - creditedOn(inv.id) - writtenOff;
  if (full <= 0n || left <= 0n || linesLeft <= 0 || collected <= 0) return 0;
  return Number((BigInt(cents(line.doctor_share)) * left * BigInt(collected)) / (full * BigInt(linesLeft)));
}

export const sharePaidOut = (lineId: Uuid) => db.doctorPayouts.some((p) => p.lines.some((l) => l.invoice_item_id === lineId));

/** A doctor's shares not paid out yet: earned (the invoice owes nothing) and still waiting. */
export function doctorShares(doctorId: Uuid) {
  const earned: { inv: InvoiceRow; line: InvoiceLineRow; share: number }[] = [];
  let awaiting = 0;
  const paidOut = new Set(db.doctorPayouts.flatMap((p) => p.lines.map((l) => l.invoice_item_id)));
  for (const inv of db.invoices) {
    if (inv.void) continue;
    const mine = inv.items.filter((l) => l.doctor_id === doctorId && !paidOut.has(l.id));
    if (!mine.length) continue;
    const f = invoiceFigures(inv);
    const settled = f.balance <= 0 && f.payer_due <= 0;
    for (const line of mine) {
      const share = payableShare(inv, line);
      if (share <= 0) continue;
      if (settled) earned.push({ inv, line, share });
      else awaiting += share;
    }
  }
  earned.sort((a, b) => a.inv.issued_at.localeCompare(b.inv.issued_at) || a.inv.number.localeCompare(b.inv.number) || a.line.position - b.line.position);
  return { earned, total: earned.reduce((s, e) => s + e.share, 0), awaiting };
}

/* ----------------------------------------------------------- cash shifts */

export const NO_SHIFT_FOR_CASH = "Open a cash shift before taking or giving back cash";
const DRAWER_FULL = "This drawer can't take more cash; close the shift and open a new one";

/** Cash taken in and paid out in a shift, in cents (backend `ShiftTotals`). */
export function shiftTotals(shiftId: Uuid) {
  const sum = <T>(rows: T[], amount: (r: T) => string) => rows.reduce((s, r) => s + cents(amount(r)), 0);
  const cashIn =
    sum(db.payments.filter((p) => p.cash_shift_id === shiftId), (p) => p.amount) +
    sum(db.admissions.flatMap((a) => a.deposits).filter((d) => d.cash_shift_id === shiftId), (d) => d.amount) +
    // A reversed cash payment to a supplier comes back into the reverser's drawer.
    sum(db.supplierPayments.filter((p) => p.reversal?.cash_shift_id === shiftId), (p) => p.amount);
  const cashOut =
    sum(db.refunds.filter((r) => r.cash_shift_id === shiftId), (r) => r.amount) +
    sum(db.admissions.flatMap((a) => a.deposit_refunds).filter((d) => d.cash_shift_id === shiftId), (d) => d.amount) +
    sum(db.doctorPayouts.filter((p) => p.cash_shift_id === shiftId), (p) => p.amount) +
    sum(db.supplierPayments.filter((p) => p.cash_shift_id === shiftId), (p) => p.amount);
  return { cashIn, cashOut };
}

export function shiftExpected(shift: CashShiftRow): number {
  const t = shiftTotals(shift.id);
  return cents(shift.opening_float) + t.cashIn - t.cashOut;
}

export const openShiftOf = (userId: Uuid) => db.cashShifts.find((s) => s.cashier.id === userId && !s.closing);

/** The actor's open shift for taking cash in (backend `drawer_for_cash`). */
export function drawerForCash(userId: Uuid, amountCents: number): CashShiftRow {
  const shift = openShiftOf(userId);
  if (!shift) throw badRequest(NO_SHIFT_FOR_CASH);
  if (shiftExpected(shift) + amountCents > MAX_MONEY_CENTS) throw badRequest(DRAWER_FULL);
  return shift;
}

/** The actor's open shift for paying cash out; never below zero (`drawer_for_cash_out`). */
export function drawerForCashOut(userId: Uuid, amountCents: number, purpose = "refund"): CashShiftRow {
  const shift = openShiftOf(userId);
  if (!shift) throw badRequest(NO_SHIFT_FOR_CASH);
  const expected = shiftExpected(shift);
  if (amountCents > expected) {
    throw badRequest(`Your drawer should only hold ${money(expected)}; not enough cash for this ${purpose}`);
  }
  return shift;
}

/* ---------------------------------------------------------------- stock */

/** A batch counts as expired on its expiry date (guide 3.10). */
export function isExpired(b: BatchRow, onDay: string = today()) {
  return b.expiry_date <= onDay;
}

/** Usable (unexpired) and expired units; `asOf` ignores batches received later (seeding the past). */
export function stockOf(medicineId: Uuid, onDay: string = today(), asOf: number = Date.now()) {
  const batches = db.batches.filter(
    (b) => b.medicine_id === medicineId && b.quantity_on_hand > 0 && Date.parse(b.received_at) <= asOf,
  );
  let usable = 0;
  let expired = 0;
  let next: string | null = null;
  for (const b of batches) {
    if (isExpired(b, onDay)) expired += b.quantity_on_hand;
    else {
      usable += b.quantity_on_hand;
      if (!next || b.expiry_date < next) next = b.expiry_date;
    }
  }
  return { usable, expired, next_expiry: next };
}

export function addMovement(
  b: BatchRow,
  kind: MovementRow["kind"],
  quantity: number,
  reason: string | null,
  reference: string | null,
  by: PersonRef | null,
  atMs: number,
): MovementRow {
  b.quantity_on_hand += quantity;
  const m: MovementRow = {
    id: uuid(),
    batch_id: b.id,
    medicine_id: b.medicine_id,
    kind,
    quantity,
    balance_after: b.quantity_on_hand,
    reason,
    reference,
    recorded_by: by,
    recorded_at: iso(atMs),
  };
  db.movements.push(m);
  return m;
}

export function medicineLabel(m: MedicineRow) {
  return [m.name, m.strength].filter(Boolean).join(" ");
}

export function dispensedSoFar(prescriptionItemId: Uuid): number {
  let n = 0;
  for (const d of db.dispensations) for (const l of d.lines) if (l.prescription_item_id === prescriptionItemId) n += l.quantity;
  return n;
}

/**
 * Dispenses against a prescription: earliest-expiry-first across unexpired batches, one
 * pharmacy invoice for exactly what was handed over. Throws 400/409 with nothing changed.
 */
export function dispense(
  rx: PrescriptionRow,
  request: { prescription_item_id: Uuid; quantity: number }[],
  by: PersonRef,
  atMs: number,
): DispensationRow {
  if (rx.status === "cancelled") throw badRequest("This prescription was cancelled");
  const day = dayOf(atMs);

  // Validate everything first: nothing is dispensed or billed on failure.
  const perItem = new Map<Uuid, number>();
  for (const line of request) {
    const item = rx.items.find((i) => i.id === line.prescription_item_id);
    if (!item) throw badRequest("That item isn't on this prescription");
    perItem.set(item.id, (perItem.get(item.id) ?? 0) + line.quantity);
  }
  const perMedicine = new Map<Uuid, number>();
  for (const [itemId, qty] of perItem) {
    const item = rx.items.find((i) => i.id === itemId)!;
    const med = byId(db.medicines, item.medicine_id)!;
    const remaining = item.quantity - dispensedSoFar(itemId);
    if (qty > remaining) throw badRequest(`Only ${remaining} of ${medicineLabel(med)} remain to be dispensed`);
    if (med.unit_price === null) throw badRequest(`${medicineLabel(med)} has no selling price yet`);
    perMedicine.set(med.id, (perMedicine.get(med.id) ?? 0) + qty);
  }
  requireStock(perMedicine, day, atMs);

  const consultation = byId(db.consultations, rx.consultation_id);
  const appointment = byId(db.appointments, consultation?.appointment_id);
  return handOver({
    patient_id: appointment?.patient_id ?? "",
    appointment_id: appointment?.id ?? null,
    prescription_id: rx.id,
    lines: [...perItem].map(([itemId, qty]) => ({
      medicine_id: rx.items.find((i) => i.id === itemId)!.medicine_id,
      quantity: qty,
      prescription_item_id: itemId,
    })),
    by,
    atMs,
  });
}

/**
 * Takes stock earliest-expiry-first across unexpired batches and issues one pharmacy
 * invoice for exactly what was handed over (backend `_hand_over`). Callers check stock
 * and prices first, so nothing here fails half way.
 */
function handOver(input: {
  patient_id: Uuid;
  appointment_id: Uuid | null;
  prescription_id: Uuid | null;
  admission_id?: Uuid;
  lines: { medicine_id: Uuid; quantity: number; prescription_item_id: Uuid | null; medication_order_id?: Uuid }[];
  by: PersonRef;
  atMs: number;
  override_reason?: string | null;
  overridden_warnings?: SafetyWarning[] | null;
}): DispensationRow {
  const { by, atMs } = input;
  const day = dayOf(atMs);
  const dispensationId = uuid();
  const lines: DispensationRow["lines"] = [];
  const invoiceLines: NewLine[] = [];
  const movements: { batch: BatchRow; qty: number }[] = [];

  for (const want of input.lines) {
    const med = byId(db.medicines, want.medicine_id)!;
    let left = want.quantity;
    const batches = db.batches
      .filter((b) => b.medicine_id === med.id && b.quantity_on_hand > 0 && !isExpired(b, day) && Date.parse(b.received_at) <= atMs)
      .sort((a, b) => a.expiry_date.localeCompare(b.expiry_date) || a.received_at.localeCompare(b.received_at));
    for (const b of batches) {
      if (left <= 0) break;
      const take = Math.min(left, b.quantity_on_hand);
      left -= take;
      lines.push({ id: uuid(), prescription_item_id: want.prescription_item_id, medication_order_id: want.medication_order_id ?? null, medicine_id: med.id, batch_id: b.id, quantity: take, unit_price: med.unit_price! });
      movements.push({ batch: b, qty: take });
    }
    invoiceLines.push({
      service_id: null,
      medicine_id: med.id,
      // As the backend writes it: name, strength and form.
      description: [med.name, med.strength, med.form].filter(Boolean).join(" "),
      quantity: want.quantity,
      unit_price: med.unit_price!,
      category: "medicines",
    });
  }

  const invoice = createInvoice({
    patient_id: input.patient_id,
    appointment_id: input.appointment_id,
    admission_id: input.admission_id,
    lines: invoiceLines,
    issued_by: by,
    at: atMs,
    dispensation_id: dispensationId,
  });
  for (const m of movements) addMovement(m.batch, "dispensed", -m.qty, null, invoice.number, by, atMs);

  const d: DispensationRow = {
    id: dispensationId,
    prescription_id: input.prescription_id,
    patient_id: input.patient_id,
    admission_id: input.admission_id ?? null,
    dispensed_by: by,
    dispensed_at: iso(atMs),
    override_reason: input.override_reason ?? null,
    overridden_warnings: input.overridden_warnings ?? null,
    lines,
    invoice_id: invoice.id,
  };
  db.dispensations.push(d);
  return d;
}

/** Stock for each medicine, checked before anything moves (`Only <n> units ...`). */
function requireStock(perMedicine: Map<Uuid, number>, day: string, atMs: number) {
  for (const [medId, qty] of perMedicine) {
    const { usable } = stockOf(medId, day, atMs);
    if (qty > usable) {
      const med = byId(db.medicines, medId)!;
      throw conflict(`Only ${usable} units of ${medicineLabel(med)} are in stock (unexpired)`);
    }
  }
}

export const SALE_WARNINGS =
  "Check these safety warnings before selling. To sell anyway, send the request again with an override_reason.";

/**
 * Over the counter (guide 3.10, backend `sell_over_the_counter`): active `otc` medicines
 * only, safety warnings refuse it unless overridden, then one handover and its invoice.
 * The caller has checked the patient isn't merged and the medicine ids exist.
 */
export function sellOverTheCounter(
  patientId: Uuid,
  wanted: { medicine_id: Uuid; quantity: number }[],
  overrideReason: string | null,
  by: PersonRef,
  atMs: number,
  onWarned: (warnings: SafetyWarning[]) => void,
): DispensationRow {
  const meds = wanted.map((w) => byId(db.medicines, w.medicine_id)!);
  const inactive = meds.filter((m) => !m.is_active).map((m) => m.name).sort();
  if (inactive.length) throw badRequest(`These medicines are no longer in use: ${inactive.join(", ")}`);
  const prescriptionOnly = meds.filter((m) => !m.otc).map((m) => m.name).sort();
  if (prescriptionOnly.length) throw badRequest(`These medicines need a prescription: ${prescriptionOnly.join(", ")}`);
  const warnings = safetyWarnings(patientId, meds.map((m) => m.id));
  if (warnings.length && !overrideReason) {
    onWarned(warnings);
    throw conflict(SALE_WARNINGS, { warnings });
  }
  for (const m of meds) if (m.unit_price === null) throw badRequest(`${medicineLabel(m)} has no selling price yet`);
  requireStock(new Map(wanted.map((w) => [w.medicine_id, w.quantity])), dayOf(atMs), atMs);
  return handOver({
    patient_id: patientId,
    appointment_id: null,
    prescription_id: null,
    lines: wanted.map((w) => ({ ...w, prescription_item_id: null })),
    by,
    atMs,
    override_reason: warnings.length ? overrideReason : null,
    overridden_warnings: warnings.length ? warnings : null,
  });
}

/**
 * Units of a stay's running orders sent to the ward (backend `supply_ward`): one handover
 * and an invoice on the stay, all or nothing. No cap: a ward is supplied as it uses.
 */
export function supplyWard(a: AdmissionRow, wanted: Map<Uuid, number>, by: PersonRef, atMs: number): DispensationRow {
  const orders = [...wanted.keys()].map((id) => a.orders.find((o) => o.id === id));
  if (orders.some((o) => !o)) throw badRequest("That medicine order isn't one of this stay's");
  const found = orders.map((o) => o!);
  const name = (o: MedicationOrderRow) => byId(db.medicines, o.medicine_id)!.name;
  const stopped = found.filter((o) => o.stop).map(name).sort();
  if (stopped.length) throw badRequest(`These medicine orders were stopped: ${stopped.join(", ")}`);
  const perMedicine = new Map<Uuid, number>();
  for (const o of found) perMedicine.set(o.medicine_id, (perMedicine.get(o.medicine_id) ?? 0) + wanted.get(o.id)!);
  requireStock(perMedicine, dayOf(atMs), atMs);
  for (const o of found) {
    const m = byId(db.medicines, o.medicine_id)!;
    if (m.unit_price === null) throw badRequest(`${medicineLabel(m)} has no selling price yet`);
  }
  return handOver({
    patient_id: a.patient_id,
    appointment_id: null,
    prescription_id: null,
    admission_id: a.id,
    lines: found.map((o) => ({ medicine_id: o.medicine_id, quantity: wanted.get(o.id)!, prescription_item_id: null, medication_order_id: o.id })),
    by,
    atMs,
  });
}

/** Units the pharmacy sent for a ward order, less what came back. */
export function suppliedFor(orderId: Uuid): number {
  return db.dispensations.reduce((s, d) => {
    const lines = d.lines.filter((l) => l.medication_order_id === orderId);
    if (lines.length === 0) return s;
    const back = returnedSoFar(d.id);
    return s + lines.reduce((n, l) => n + l.quantity - (back.get(l.id) ?? 0), 0);
  }, 0);
}

/* ------------------------------------------------------- medicine returns */

/** Units of each handover line already given back. */
export function returnedSoFar(dispensationId: Uuid): Map<Uuid, number> {
  const out = new Map<Uuid, number>();
  for (const r of db.medicineReturns) {
    if (r.dispensation_id !== dispensationId) continue;
    for (const l of r.lines) out.set(l.dispensation_item_id, (out.get(l.dispensation_item_id) ?? 0) + l.quantity);
  }
  return out;
}

/** Taken off the invoice by medicine returns, in cents. */
export function returnedOn(invoiceId: Uuid): number {
  return db.medicineReturns.filter((r) => r.invoice_id === invoiceId).reduce((s, r) => s + cents(r.amount), 0);
}

export const NOT_RESELLABLE = "Returned by the patient, not resellable";

/* ------------------------------------------------------------- periods */

/** Report period from query (guide 3.11): defaults, ≤ 366 days, from ≤ to. */
export function reportPeriod(from: string | undefined, to: string | undefined) {
  const dateTo = to ?? today();
  const dateFrom = from ?? dateTo.slice(0, 8) + "01";
  // The backend's sentences (app/services/report.py).
  if (dateFrom > dateTo) throw badRequest("date_from must not be after date_to");
  if (daysBetween(dateFrom, dateTo) + 1 > 366) throw badRequest("A report covers at most 366 days");
  const days: string[] = [];
  for (let d = dateFrom; d <= dateTo; d = addDays(d, 1)) days.push(d);
  return { dateFrom, dateTo, days };
}

/* ------------------------------------------------------------- safety */

// Backend `app/services/prescription_safety.py`: words, not a drug database.
const SAFETY_NOISE = new Set([
  "allergy", "allergic", "intolerance", "reaction", "drug", "drugs", "medicine", "medicines", "group",
  "class", "acid", "sodium", "potassium", "hydrochloride", "trihydrate", "monohydrate", "sulfate", "sulphate",
]);

function safetyWords(...texts: (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const t of texts) for (const w of (t ?? "").toLowerCase().match(/[a-z0-9]+/g) ?? []) out.add(w);
  return [...out].filter((w) => w.length >= 4 && !SAFETY_NOISE.has(w));
}

/**
 * Warnings before medicines go to a patient (prescribing, counter sales, ward orders):
 * active allergies the medicines match, and the same drug twice. `medicineIds` in order,
 * one per item.
 */
export function safetyWarnings(patientId: Uuid, medicineIds: Uuid[]): SafetyWarning[] {
  const meds = medicineIds.map((id) => byId(db.medicines, id)).filter((m): m is MedicineRow => !!m);
  const label = (m: MedicineRow) => {
    const details = [m.generic_name, m.drug_class].filter(Boolean).join(", ");
    return details ? `${m.name} (${details})` : m.name;
  };
  const warnings: SafetyWarning[] = [];
  const allergies = db.history.filter(
    (e) => e.patient_id === patientId && e.category === "allergy" && e.versions.at(-1)!.status === "active",
  );
  const distinct = [...new Map(meds.map((m) => [m.id, m])).values()];
  for (const a of allergies) {
    const v = a.versions.at(-1)!;
    const allergen = safetyWords(v.title);
    for (const m of distinct) {
      const terms = safetyWords(m.name, m.generic_name, m.drug_class);
      if (!allergen.some((x) => terms.some((y) => x.startsWith(y) || y.startsWith(x)))) continue;
      const severity = v.severity ? ` (${v.severity.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())})` : "";
      warnings.push({
        kind: "allergy",
        message: `${label(m)} may trigger the recorded allergy: ${v.title}${severity}`,
        medicine_ids: [m.id],
        allergy_entry_id: a.id,
      });
    }
  }
  const groups = new Map<string, MedicineRow[]>();
  for (const m of meds) {
    const key = (m.generic_name ?? "").trim().toLowerCase() || `id:${m.id}`;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  for (const same of groups.values()) {
    if (same.length < 2) continue;
    const names = [...new Set(same.map((m) => m.name))].sort();
    warnings.push({
      kind: "duplicate_drug",
      message:
        names.length === 1
          ? `${names[0]} is on this prescription ${same.length} times`
          : `${names.join(" and ")} are the same drug (${same[0].generic_name})`,
      medicine_ids: [...new Set(same.map((m) => m.id))],
    });
  }
  return warnings;
}

/* ------------------------------------------------------ supplier accounts */

/** What a delivery cost at each arrival's cost, in cents; null if any cost is unknown. */
export function deliveryValueCents(deliveryId: Uuid): number | null {
  const d = byId(db.deliveries, deliveryId);
  if (!d || d.lines.some((l) => l.unit_cost === null)) return null;
  return d.lines.reduce((s, l) => s + cents(l.unit_cost!) * l.quantity, 0);
}

export const returnCreditCents = (r: SupplierReturnRow) => r.lines.reduce((s, l) => s + cents(l.unit_credit) * l.quantity, 0);

/**
 * One supplier's account as of today (backend `SupplierAccountService.account`): live
 * invoices less payments not reversed and returns' credit, credits applied to the oldest
 * due date first.
 */
export function supplierAccount(supplierId: Uuid, onDay: string = today()) {
  const invoices = db.supplierInvoices
    .filter((i) => i.supplier_id === supplierId)
    .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.recorded_at.localeCompare(b.recorded_at) || a.id.localeCompare(b.id));
  const live = invoices.filter((i) => !i.cancellation);
  const payments = db.supplierPayments.filter((p) => p.supplier_id === supplierId).sort((a, b) => a.paid_at.localeCompare(b.paid_at));
  const returns = db.supplierReturns.filter((r) => r.supplier_id === supplierId).sort((a, b) => a.returned_at.localeCompare(b.returned_at));
  const invoiced = live.reduce((s, i) => s + cents(i.amount), 0);
  const paid = payments.filter((p) => !p.reversal).reduce((s, p) => s + cents(p.amount), 0);
  const credited = returns.reduce((s, r) => s + returnCreditCents(r), 0);
  const open = new Map<Uuid, number>();
  let left = paid + credited;
  for (const i of live) {
    const applied = Math.min(cents(i.amount), Math.max(left, 0));
    left -= applied;
    open.set(i.id, cents(i.amount) - applied);
  }
  const overdue = invoices.filter((i) => i.due_date < onDay).reduce((s, i) => s + (open.get(i.id) ?? 0), 0);
  return { invoices, live, payments, returns, invoiced, paid, credited, balance: invoiced - paid - credited, open, overdue, today: onDay };
}

/** Units of an arrival already sent back. */
export function returnedFromArrival(deliveryLineId: Uuid): number {
  return db.supplierReturns.flatMap((r) => r.lines).filter((l) => l.delivery_line_id === deliveryLineId).reduce((s, l) => s + l.quantity, 0);
}

/** Every supplier with a balance, largest first, with what is open by age (`payables`). */
export function payablesRows(onDay: string = today()) {
  const ids = new Set([...db.supplierInvoices.map((i) => i.supplier_id), ...db.supplierPayments.map((p) => p.supplier_id), ...db.supplierReturns.map((r) => r.supplier_id)]);
  const rows = [];
  for (const id of ids) {
    const a = supplierAccount(id, onDay);
    if (a.balance === 0) continue;
    const sup = byId(db.suppliers, id)!;
    const buckets = { not_due: 0, overdue_1_30: 0, overdue_31_60: 0, overdue_61_90: 0, overdue_over_90: 0 };
    const stillOpen = a.live.filter((i) => (a.open.get(i.id) ?? 0) > 0);
    for (const i of stillOpen) {
      const late = daysBetween(i.due_date, onDay);
      const key = late <= 0 ? "not_due" : late <= 30 ? "overdue_1_30" : late <= 60 ? "overdue_31_60" : late <= 90 ? "overdue_61_90" : "overdue_over_90";
      buckets[key] += a.open.get(i.id)!;
    }
    rows.push({
      supplier_id: id,
      name: sup.name,
      phone: sup.phone,
      open_invoices: stillOpen.length,
      oldest_due_date: stillOpen.length ? stillOpen.map((i) => i.due_date).sort()[0] : null,
      balance: money(a.balance),
      not_due: money(buckets.not_due),
      overdue_1_30: money(buckets.overdue_1_30),
      overdue_31_60: money(buckets.overdue_31_60),
      overdue_61_90: money(buckets.overdue_61_90),
      overdue_over_90: money(buckets.overdue_over_90),
    });
  }
  return rows.sort((x, y) => cents(y.balance) - cents(x.balance) || x.name.toLowerCase().localeCompare(y.name.toLowerCase()));
}

/* ------------------------------------------------ follow-ups and referrals */

const UPCOMING: readonly AppointmentRow["status"][] = ["scheduled", "checked_in", "in_consultation"];

/** The visits linked to a follow-up or referral: the upcoming one and the latest completed one. */
function linkedVisits(linked: (a: AppointmentRow) => boolean) {
  const visits = db.appointments
    .filter((a) => linked(a) && (UPCOMING.includes(a.status) || a.status === "completed"))
    .sort((x, y) => x.queue_date.localeCompare(y.queue_date) || x.created_at.localeCompare(y.created_at));
  return {
    upcoming: visits.filter((a) => UPCOMING.includes(a.status)).at(-1) ?? null,
    done: visits.filter((a) => a.status === "completed").at(-1) ?? null,
  };
}

/** Where a follow-up stands as of `onDay` (backend `FollowUpRepository._state`). */
export function followUpOf(consultationId: Uuid, followUpDate: string, onDay: string = today()) {
  const v = linkedVisits((a) => a.follow_up_of === consultationId);
  const state = v.done ? "attended" : v.upcoming ? "booked" : followUpDate < onDay ? "missed" : "due";
  return { state, appointment: state === "attended" ? v.done : state === "booked" ? v.upcoming : null } as const;
}

/** Where a referral stands (backend `ReferralRepository._state`). */
export function referralStateOf(r: ReferralRow) {
  const v = linkedVisits((a) => a.referral_id === r.id);
  const state = r.cancellation ? "cancelled" : v.done ? "seen" : v.upcoming ? "booked" : "pending";
  return { state, appointment: state === "seen" ? v.done : state === "booked" ? v.upcoming : null } as const;
}

export const hasUpcoming = (linked: (a: AppointmentRow) => boolean) => db.appointments.some((a) => linked(a) && UPCOMING.includes(a.status));

/** A consultation version's diagnoses as one line, `Asthma (J45.909); Rhinitis [provisional]`, or null. */
export function diagnosisLine(v: ConsultationVersion): string | null {
  const parts = v.diagnoses.map(
    (d) => `${d.description}${d.icd10_code ? ` (${d.icd10_code})` : ""}${d.kind === "provisional" ? " [provisional]" : ""}`,
  );
  return parts.join("; ") || null;
}

/* ------------------------------------------------------------ laboratory */

function ageIn(unit: LabAgeUnit, born: string, on: string): number {
  const [by, bm, bd] = born.split("-").map(Number);
  const [oy, om, od] = on.split("-").map(Number);
  if (unit === "days") return Math.round((Date.UTC(oy, om - 1, od) - Date.UTC(by, bm - 1, bd)) / 86_400_000);
  const months = (oy - by) * 12 + om - bm - (od < bd ? 1 : 0);
  return unit === "months" ? months : Math.floor(months / 12);
}

/** Whether a range fits the patient on `on`: a sex condition needs that sex, an age band a birth date. */
function rangeFits(r: LabRange, sex: Sex, born: string | null, on: string): boolean {
  if (r.sex && r.sex !== sex) return false;
  if (r.age_from === 0 && r.age_to == null) return true;
  if (!born) return false;
  const age = ageIn(r.age_unit, born, on);
  return r.age_from <= age && (r.age_to == null || age < r.age_to);
}

/**
 * One reported value as the backend keeps it: the parameter's name and unit, the first
 * range that fits the patient on the sample's day (else the parameter's own limits), and
 * numeric values flagged low, normal or high against it.
 */
export function labValueOf(p: LabParameter, value: string, patient: PatientRow, sampleDay: Day): LabValue {
  const range = p.ranges.find((r) => rangeFits(r, patient.sex, patient.date_of_birth, sampleDay));
  const ref = range ?? p;
  const numeric = p.kind === "numeric" ? Number(value) : null;
  let flag: LabValue["flag"] = null;
  if (numeric != null && (ref.reference_low != null || ref.reference_high != null)) {
    flag = ref.reference_low != null && numeric < ref.reference_low ? "low" : ref.reference_high != null && numeric > ref.reference_high ? "high" : "normal";
  }
  return {
    name: p.name,
    unit: p.unit,
    value,
    value_numeric: numeric,
    reference_low: ref.reference_low,
    reference_high: ref.reference_high,
    reference_text: ref.reference_text,
    flag,
  };
}
