/**
 * Rows to response shapes. Every function returns an exact type from src/api/types.ts,
 * so the compiler checks the mock against what the frontend expects.
 */
import type {
  MedicationOrder,
  StaffSummary,
  Appointment,
  AppointmentDetail,
  Batch,
  CashShift,
  CashShiftDetail,
  ClinicalNote,
  Consultation,
  CreditNote,
  CreditNoteListed,
  ConsultationDetail,
  ConsultationSummary,
  CurrentUser,
  Department,
  DepartmentRef,
  Dispensation,
  DispensingStatus,
  Doctor,
  DoctorEarnings,
  DoctorPayout,
  DoctorPayoutSummary,
  DoctorRef,
  EarningsDoctor,
  Claim,
  InvoiceClaim,
  PayerPayment,
  PayerPaymentSummary,
  PayerSummary,
  Policy,
  ExpiringBatch,
  HistoryEntry,
  HistoryEntryDetail,
  Invoice,
  Leave,
  Medicine,
  MedicineRef,
  MedicineReturn,
  PurchaseOrder,
  PurchaseOrderSummary,
  Supplier,
  SupplierSummary,
  FollowUp,
  Referral,
  ReferralListed,
  Certificate,
  PrescriptionTemplate,
  ReferralLetter,
  SupplierAccount,
  SupplierInvoice,
  SupplierPayment,
  SupplierReturn,
  DeliveryLine,
  Patient,
  PatientSummary,
  Payment,
  Prescription,
  Refund,
  Role,
  Schedule,
  Service,
  Staff,
  StockMovement,
  StockRow,
  User,
  Uuid,
  VitalSigns,
} from "@/api/types";
import {
  byId,
  dispensedSoFar,
  invoiceFigures,
  isExpired,
  returnedSoFar, suppliedFor,
  paymentRefunded,
  permissionsOf,
  claimFigures,
  doctorShares,
  shiftTotals,
  deliveryValueCents,
  returnCreditCents,
  supplierAccount,
  followUpOf,
  referralStateOf,
  stockOf,
} from "./domain";
import { cents, money } from "./lib/money";
import { ageOn, daysBetween, HOSPITAL_TZ, today } from "./lib/time";
import {
  db,
  type AppointmentRow,
  type BatchRow,
  type MedicineReturnRow,
  type DeliveryRow,
  type PurchaseOrderRow,
  type SupplierRow,
  type ReferralRow,
  type CertificateRow,
  type PrescriptionTemplateRow,
  type ReferralLetterRow,
  type SupplierInvoiceRow,
  type SupplierPaymentRow,
  type SupplierReturnRow,
  type CashShiftRow,
  type ConsultationRow,
  type CreditNoteRow,
  type DepartmentRow,
  type DispensationRow,
  type HistoryEntryRow,
  type InvoiceRow,
  type LeaveRow,
  type MedicineRow,
  type MovementRow,
  type NoteRow,
  type PatientRow,
  type PaymentRow,
  type PrescriptionRow,
  type RefundRow,
  type ServiceRow,
  type StaffRow,
  type UserRow,
  type VitalSignsRow,
  type AdmissionRow,
  type MedicationOrderRow,
  type DoctorPayoutRow,
  type ClaimRow,
  type PayerPaymentRow,
  type PolicyRow,
} from "./store";

/* ---------------------------------------------------------- accounts */

export function userView(u: UserRow): User {
  return {
    id: u.id,
    email: u.email,
    full_name: u.full_name,
    roles: db.roles.filter((r) => u.role_ids.includes(r.id)).map((r) => ({ id: r.id, name: r.name })),
    is_active: u.is_active,
    email_verified: u.email_verified,
    two_factor_enabled: u.two_factor_enabled,
    created_at: u.created_at,
  };
}

export function meView(u: UserRow): CurrentUser {
  return { ...userView(u), permissions: [...permissionsOf(u)].sort() };
}

export function roleView(r: Role): Role {
  return { ...r, permissions: [...r.permissions].sort() };
}

/* --------------------------------------------------------- structure */

export function departmentRef(id: Uuid | null | undefined): DepartmentRef {
  const d = byId(db.departments, id);
  return d ? { id: d.id, name: d.name, code: d.code } : { id: id ?? "", name: "Unknown department" };
}

export function departmentView(d: DepartmentRow): Department {
  const head = byId(db.staff, d.head_staff_id);
  return { ...d, head: head ? { id: head.id, full_name: head.full_name } : null };
}

export function staffView(s: StaffRow): Staff {
  const { department_id, doctor, ...rest } = s;
  return {
    ...rest,
    department: department_id ? departmentRef(department_id) : null,
    doctor: doctor
      ? {
          medical_registration_number: doctor.medical_registration_number,
          qualifications: doctor.qualifications,
          bio: doctor.bio,
          specializations: doctor.specialization_ids
            .map((id) => byId(db.specializations, id))
            .filter((x) => !!x)
            .map((x) => ({ id: x.id, name: x.name })),
          departments: doctor.department_ids.map((id) => departmentRef(id)),
        }
      : null,
  };
}

export function doctorRef(id: Uuid): DoctorRef {
  const s = byId(db.staff, id);
  return { id, full_name: s?.full_name ?? "Unknown doctor" };
}

export function doctorView(s: StaffRow): Doctor {
  const v = staffView(s);
  return {
    id: s.id,
    full_name: s.full_name,
    employee_number: s.employee_number,
    designation: s.designation,
    qualifications: s.doctor?.qualifications ?? null,
    specializations: v.doctor?.specializations ?? [],
    departments: v.doctor?.departments ?? [],
  };
}

export function scheduleView(doctorId: Uuid): Schedule {
  return {
    doctor_id: doctorId,
    timezone: HOSPITAL_TZ,
    blocks: db.schedule
      .filter((b) => b.doctor_id === doctorId)
      .sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time))
      .map((b) => ({
        id: b.id,
        weekday: b.weekday,
        start_time: b.start_time,
        end_time: b.end_time,
        slot_minutes: b.slot_minutes,
        department: departmentRef(b.department_id),
      })),
  };
}

export function leaveView(l: LeaveRow): Leave {
  return {
    id: l.id,
    start_date: l.start_date,
    end_date: l.end_date,
    reason: l.reason,
    created_at: l.created_at,
    created_by: l.created_by,
  };
}

/* ----------------------------------------------------------- patients */

export function patientView(p: PatientRow): Patient {
  return { ...p, age: ageOn(p.date_of_birth) };
}

/** The patient as the API embeds them elsewhere (backend `PatientSummary`). */
export function patientRef(id: Uuid): PatientSummary {
  const p = byId(db.patients, id);
  return p
    ? { id, patient_number: p.patient_number, full_name: p.full_name, sex: p.sex, date_of_birth: p.date_of_birth, phone: p.phone }
    : { id, patient_number: "", full_name: "Unknown patient", sex: "unknown", date_of_birth: null, phone: null };
}

/** Lists and writes (backend `HistoryEntryPublic`): the latest version only. */
export function historyView(e: HistoryEntryRow): HistoryEntry {
  return {
    id: e.id,
    category: e.category,
    created_at: e.created_at,
    version_count: e.versions.length,
    current: e.versions[e.versions.length - 1],
  };
}

/** `GET .../medical-history/{id}` (backend `HistoryEntryDetail`). */
export function historyDetailView(e: HistoryEntryRow): HistoryEntryDetail {
  return { ...historyView(e), versions: e.versions };
}

/* ------------------------------------------------------- appointments */

/** Lists, queues and every action's response (backend `AppointmentPublic`): no trail. */
export function appointmentView(a: AppointmentRow): Appointment {
  return {
    id: a.id,
    patient: patientRef(a.patient_id),
    doctor: doctorRef(a.doctor_id),
    department: departmentRef(a.department_id),
    kind: a.kind,
    status: a.status,
    start_at: a.start_at,
    end_at: a.end_at,
    queue_date: a.queue_date,
    queue_number: a.queue_number,
    urgent: a.urgent,
    stepped_out_at: a.stepped_out_at,
    reason_for_visit: a.reason_for_visit,
    follow_up_of: a.follow_up_of,
    referral_id: a.referral_id,
    cancel_reason: a.cancel_reason,
    created_at: a.created_at,
  };
}

/** `GET /appointments/{id}` only (backend `AppointmentDetail`): with the trail. */
export function appointmentDetailView(a: AppointmentRow): AppointmentDetail {
  return { ...appointmentView(a), events: a.events };
}

/* ----------------------------------------------------------- clinical */

/** What writes return (backend `ConsultationPublic`): the latest version only. */
export function consultationView(c: ConsultationRow): Consultation {
  const appt = byId(db.appointments, c.appointment_id)!;
  return {
    id: c.id,
    appointment_id: c.appointment_id,
    patient: patientRef(appt.patient_id),
    doctor: doctorRef(appt.doctor_id),
    signed_at: c.signed_at,
    created_at: c.created_at,
    version_count: c.versions.length,
    current: c.versions[c.versions.length - 1],
  };
}

/** What the reads return (backend `ConsultationDetail`): every version, oldest first. */
export function consultationDetailView(c: ConsultationRow): ConsultationDetail {
  return { ...consultationView(c), versions: c.versions };
}

/** Backend `ConsultationSummary`: the primary diagnosis's description, if there is one. */
export function consultationSummary(c: ConsultationRow): ConsultationSummary {
  const appt = byId(db.appointments, c.appointment_id)!;
  const cur = c.versions[c.versions.length - 1];
  return {
    id: c.id,
    visit_date: appt.queue_date,
    doctor: doctorRef(appt.doctor_id),
    status: cur.status,
    primary_diagnosis: cur.diagnoses.find((d) => d.kind === "primary")?.description ?? null,
    created_at: c.created_at,
  };
}

export function noteView(n: NoteRow): ClinicalNote {
  return { ...n, corrected: db.notes.some((o) => o.corrects_note_id === n.id) };
}

/* ------------------------------------------------------ prescriptions */

export function staffSummary(id: string | null): StaffSummary | null {
  const s = id ? byId(db.staff, id) : undefined;
  return s ? { id: s.id, employee_number: s.employee_number, full_name: s.full_name } : null;
}

export function medicineRef(id: Uuid): MedicineRef {
  const m = byId(db.medicines, id);
  return m
    ? { id: m.id, name: m.name, generic_name: m.generic_name, form: m.form, strength: m.strength }
    : { id, name: "Unknown medicine" };
}

export function prescriptionView(rx: PrescriptionRow): Prescription {
  const c = byId(db.consultations, rx.consultation_id)!;
  const appt = byId(db.appointments, c.appointment_id)!;
  return {
    id: rx.id,
    consultation_id: rx.consultation_id,
    patient: patientRef(appt.patient_id),
    doctor: doctorRef(appt.doctor_id),
    status: rx.status,
    items: rx.items.map(({ medicine_id, ...item }) => ({ ...item, medicine: medicineRef(medicine_id) })),
    notes: rx.notes,
    issued_by: rx.issued_by,
    issued_at: rx.issued_at,
    cancellation: rx.cancellation,
    override_reason: rx.override_reason,
    overridden_warnings: rx.overridden_warnings,
  };
}

/* ------------------------------------------------------------ billing */

export function serviceView(s: ServiceRow): Service {
  const { doctor_id, department_id, ...rest } = s;
  return {
    ...rest,
    doctor: doctor_id ? doctorRef(doctor_id) : null,
    department: department_id ? departmentRef(department_id) : null,
  };
}

export function refundView(r: RefundRow): Refund {
  return {
    number: r.number,
    amount: r.amount,
    method: r.method,
    reason: r.reason,
    cash_shift_id: r.cash_shift_id,
    refunded_by: r.refunded_by,
    refunded_at: r.refunded_at,
  };
}

export function paymentView(p: PaymentRow): Payment {
  const refunded = paymentRefunded(p);
  return {
    ...p,
    refunded: money(refunded),
    refundable: money(cents(p.amount) - refunded),
    refunds: db.refunds.filter((r) => r.payment_id === p.id).map(refundView),
  };
}

/** Lists and details alike carry the lines and payments (backend `InvoicePublic`). */
export function invoiceView(inv: InvoiceRow): Invoice {
  const f = invoiceFigures(inv);
  const { patient_id, items, ...rest } = inv;
  return {
    ...rest,
    patient: patientRef(patient_id),
    items: items.map(({ category: _category, doctor_id: _doctor, doctor_share: _share, ...line }) => line),
    returned: money(f.returned),
    credited: money(f.credited),
    covered: money(f.covered),
    payer_due: money(f.payer_due),
    paid: money(f.paid),
    refunded: money(f.refunded),
    balance: money(f.balance),
    status: f.status,
    claims: db.claims
      .filter((c) => c.invoice_id === inv.id)
      .sort((a, b) => a.claimed_at.localeCompare(b.claimed_at))
      .map(invoiceClaimView),
    credit_notes: db.creditNotes
      .filter((n) => n.invoice_id === inv.id)
      .sort((a, b) => a.issued_at.localeCompare(b.issued_at))
      .map(creditNoteView),
    payments: db.payments
      .filter((p) => p.invoice_id === inv.id)
      .sort((a, b) => a.received_at.localeCompare(b.received_at))
      .map(paymentView),
  };
}

export function creditNoteView(n: CreditNoteRow): CreditNote {
  const { patient_id: _patientId, ...rest } = n;
  return { ...rest, refunds: db.refunds.filter((r) => r.credit_note_id === n.id).map(refundView) };
}

export function creditNoteListedView(n: CreditNoteRow): CreditNoteListed {
  const inv = db.invoices.find((i) => i.id === n.invoice_id);
  return { ...creditNoteView(n), invoice_number: inv?.number ?? "", patient: patientRef(n.patient_id) };
}

/* -------------------------------------------------------- cash shifts */

export function cashShiftView(s: CashShiftRow): CashShift {
  const t = shiftTotals(s.id);
  const c = s.closing;
  return {
    id: s.id,
    number: s.number,
    cashier: s.cashier,
    opening_float: s.opening_float,
    opened_at: s.opened_at,
    is_open: !c,
    cash_in: money(t.cashIn),
    cash_out: money(t.cashOut),
    // Once closed, what it should have held stays as stored.
    expected: c ? c.expected : money(cents(s.opening_float) + t.cashIn - t.cashOut),
    counted: c?.counted ?? null,
    difference: c?.difference ?? null,
    reason: c?.reason ?? null,
    closed_by: c?.closed_by ?? null,
    closed_at: c?.closed_at ?? null,
  };
}

export function cashShiftDetailView(s: CashShiftRow): CashShiftDetail {
  const invoiceNumber = (invoiceId: string) => db.invoices.find((i) => i.id === invoiceId)?.number ?? "";
  const byAt = (a: { at: string }, b: { at: string }) => a.at.localeCompare(b.at);
  return {
    ...cashShiftView(s),
    payments: db.payments
      .filter((p) => p.cash_shift_id === s.id)
      .map((p) => ({ number: p.receipt_number, invoice_number: invoiceNumber(p.invoice_id), amount: p.amount, at: p.received_at }))
      .sort(byAt),
    refunds: db.refunds
      .filter((r) => r.cash_shift_id === s.id)
      .map((r) => {
        const p = db.payments.find((x) => x.id === r.payment_id);
        return { number: r.number, invoice_number: p ? invoiceNumber(p.invoice_id) : "", amount: r.amount, at: r.refunded_at };
      })
      .sort(byAt),
    deposits: db.admissions
      .flatMap((a) => a.deposits.filter((d) => d.cash_shift_id === s.id).map((d) => ({ number: d.number, admission_number: a.number, amount: d.amount, at: d.received_at })))
      .sort(byAt),
    deposit_refunds: db.admissions
      .flatMap((a) => a.deposit_refunds.filter((d) => d.cash_shift_id === s.id).map((d) => ({ number: d.number, admission_number: a.number, amount: d.amount, at: d.refunded_at })))
      .sort(byAt),
    doctor_payouts: db.doctorPayouts
      .filter((p) => p.cash_shift_id === s.id)
      .map((p) => ({ number: p.number, doctor_name: doctorRef(p.doctor_id).full_name, amount: p.amount, at: p.paid_at }))
      .sort(byAt),
    supplier_payments: db.supplierPayments
      .filter((p) => p.cash_shift_id === s.id)
      .map((p) => ({ number: p.number, supplier_name: byId(db.suppliers, p.supplier_id)?.name ?? "", amount: p.amount, at: p.paid_at }))
      .sort(byAt),
    supplier_reversals: db.supplierPayments
      .filter((p) => p.reversal?.cash_shift_id === s.id)
      .map((p) => ({ number: p.number, supplier_name: byId(db.suppliers, p.supplier_id)?.name ?? "", amount: p.amount, at: p.reversal!.reversed_at }))
      .sort(byAt),
  };
}

/* ------------------------------------------ insurers and companies */

export function payerSummary(id: string): PayerSummary {
  const p = byId(db.payers, id);
  return { id, name: p?.name ?? "Unknown payer", kind: p?.kind ?? "insurance" };
}

export function policyView(p: PolicyRow): Policy {
  const { payer_id, ...rest } = p;
  return { ...rest, payer: payerSummary(payer_id) };
}

export function invoiceClaimView(c: ClaimRow): InvoiceClaim {
  const f = claimFigures(c);
  const { invoice_id: _invoice, payer_id, policy_set_by_id: _setBy, adjustments, refunds, ...rest } = c;
  return {
    ...rest,
    payer: payerSummary(payer_id),
    handed_back: money(f.handed_back),
    written_off: money(f.written_off),
    received: money(f.received),
    refunded: money(f.refunded),
    outstanding: money(f.outstanding),
    status: f.status,
    adjustments: adjustments.map((a) => ({ ...a })),
    refunds: refunds.map((r) => ({ ...r })),
  };
}

export function claimView(c: ClaimRow): Claim {
  const inv = byId(db.invoices, c.invoice_id)!;
  return {
    ...invoiceClaimView(c),
    policy_set_by_claimer: c.policy_set_by_id === c.claimed_by.id,
    patient: patientRef(inv.patient_id),
    invoice: { id: inv.id, number: inv.number, total: inv.total, balance: money(invoiceFigures(inv).balance), issued_at: inv.issued_at },
  };
}

export function payerPaymentSummaryView(p: PayerPaymentRow): PayerPaymentSummary {
  const { payer_id, lines: _lines, ...rest } = p;
  return { ...rest, payer: payerSummary(payer_id) };
}

export function payerPaymentView(p: PayerPaymentRow): PayerPayment {
  return {
    ...payerPaymentSummaryView(p),
    claims: p.lines.map((l) => ({ ...l, claim_number: byId(db.claims, l.claim_id)?.number ?? "" })),
  };
}

/* ---------------------------------------- doctors' fee shares, payouts */

function earningsDoctor(id: string): EarningsDoctor {
  return { id, employee_number: byId(db.staff, id)?.employee_number ?? "", full_name: doctorRef(id).full_name };
}

export function earningsView(doctorId: string): DoctorEarnings {
  const s = doctorShares(doctorId);
  return {
    doctor: earningsDoctor(doctorId),
    lines: s.earned.map(({ inv, line, share }) => ({
      invoice_item_id: line.id,
      invoice_number: inv.number,
      issued_at: inv.issued_at,
      patient_number: patientRef(inv.patient_id).patient_number,
      description: line.description,
      amount: line.amount,
      share: money(share),
    })),
    total: money(s.total),
    awaiting_payment: money(s.awaiting),
  };
}

export function payoutSummaryView(p: DoctorPayoutRow): DoctorPayoutSummary {
  return { id: p.id, number: p.number, amount: p.amount, method: p.method, reference: p.reference, paid_by: p.paid_by, paid_at: p.paid_at };
}

export function payoutView(p: DoctorPayoutRow): DoctorPayout {
  return {
    ...payoutSummaryView(p),
    doctor: earningsDoctor(p.doctor_id),
    note: p.note,
    cash_shift_id: p.cash_shift_id,
    lines: p.lines.map((l) => {
      const inv = db.invoices.find((i) => i.items.some((x) => x.id === l.invoice_item_id));
      return {
        ...l,
        invoice_number: inv?.number ?? "",
        description: inv?.items.find((x) => x.id === l.invoice_item_id)?.description ?? "",
      };
    }),
  };
}

/* ----------------------------------------------------------- pharmacy */

export function medicineView(m: MedicineRow): Medicine {
  return { ...m };
}

export function batchView(b: BatchRow): Batch {
  const { medicine_id, ...rest } = b;
  return { ...rest, medicine: medicineRef(medicine_id) };
}

export function expiringView(b: BatchRow): ExpiringBatch {
  return { batch: batchView(b), expired: isExpired(b), days_left: daysBetween(today(), b.expiry_date) };
}

export function movementView(m: MovementRow): StockMovement {
  const { medicine_id: _medicineId, ...rest } = m;
  return rest;
}

export function stockRowView(m: MedicineRow): StockRow {
  const s = stockOf(m.id);
  return {
    medicine: medicineRef(m.id),
    usable: s.usable,
    expired: s.expired,
    next_expiry: s.next_expiry,
    reorder_level: m.reorder_level,
    low: s.usable <= m.reorder_level,
  };
}

/** A stay's medicine order with what the pharmacy sent for it (guide 3.15). */
export function medicationOrderView(a: AdmissionRow, o: MedicationOrderRow): MedicationOrder {
  const { medicine_id, doctor_id, ...rest } = o;
  return {
    ...rest,
    admission_id: a.id,
    medicine: medicineRef(medicine_id),
    doctor: staffSummary(doctor_id)!,
    active: a.status === "admitted" && !o.stop,
    supplied: suppliedFor(o.id),
    doses: [...o.doses].sort((x, y) => x.at.localeCompare(y.at)),
  };
}

export function dispensationView(d: DispensationRow): Dispensation {
  const inv = byId(db.invoices, d.invoice_id);
  const returned = returnedSoFar(d.id);
  return {
    id: d.id,
    prescription_id: d.prescription_id,
    admission_id: d.admission_id,
    patient_id: d.patient_id,
    invoice: { id: d.invoice_id, number: inv?.number ?? "", total: inv?.total ?? "0.00" },
    items: d.lines.map((l) => {
      const b = byId(db.batches, l.batch_id);
      return {
        id: l.id,
        prescription_item_id: l.prescription_item_id,
        medication_order_id: l.medication_order_id,
        medicine: medicineRef(l.medicine_id),
        batch_number: b?.batch_number ?? "",
        expiry_date: b?.expiry_date ?? "",
        quantity: l.quantity,
        returned: returned.get(l.id) ?? 0,
      };
    }),
    returns: db.medicineReturns
      .filter((r) => r.dispensation_id === d.id)
      .sort((a, b) => a.returned_at.localeCompare(b.returned_at))
      .map((r) => medicineReturnView(r, null)),
    dispensed_by: d.dispensed_by,
    dispensed_at: d.dispensed_at,
    override_reason: d.override_reason,
    overridden_warnings: d.overridden_warnings,
  };
}

/**
 * A medicine return. `balance` is what was owed right after it, given only in the 201;
 * listed under a dispensation, `invoice_balance` and `refunds` are null (guide 3.10).
 */
export function medicineReturnView(r: MedicineReturnRow, balance: string | null): MedicineReturn {
  const inv = byId(db.invoices, r.invoice_id);
  const d = byId(db.dispensations, r.dispensation_id);
  return {
    id: r.id,
    number: r.number,
    dispensation_id: r.dispensation_id,
    invoice: { id: r.invoice_id, number: inv?.number ?? "", total: inv?.total ?? "0.00" },
    invoice_balance: balance,
    items: r.lines.map((l) => {
      const line = d?.lines.find((x) => x.id === l.dispensation_item_id);
      const b = byId(db.batches, line?.batch_id);
      return {
        dispensation_item_id: l.dispensation_item_id,
        medicine: medicineRef(line?.medicine_id ?? ""),
        batch_number: b?.batch_number ?? "",
        quantity: l.quantity,
        resellable: l.resellable,
        unit_price: l.unit_price,
        amount: l.amount,
      };
    }),
    amount: r.amount,
    reason: r.reason,
    refunds: balance === null ? null : db.refunds.filter((x) => x.medicine_return_id === r.id).map(refundView),
    returned_by: r.returned_by,
    returned_at: r.returned_at,
  };
}

/* ------------------------------------------------------------ purchasing */

export function supplierView(sup: SupplierRow): Supplier {
  return { ...sup };
}

function supplierSummary(id: string): SupplierSummary {
  const sup = byId(db.suppliers, id);
  return { id, name: sup?.name ?? "" };
}

/** Units of each order line that have arrived. */
export function receivedByLine(orderId: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const d of db.deliveries) {
    if (d.order_id !== orderId) continue;
    for (const l of d.lines) out.set(l.order_line_id, (out.get(l.order_line_id) ?? 0) + l.quantity);
  }
  return out;
}

/** Approved, and every line has had all its units (backend `fully_received`). */
export function fullyReceived(o: PurchaseOrderRow): boolean {
  if (o.status !== "approved") return false;
  const got = receivedByLine(o.id);
  return o.lines.every((l) => (got.get(l.id) ?? 0) >= l.quantity);
}

function orderedValue(o: PurchaseOrderRow): string | null {
  if (o.lines.some((l) => l.unit_cost === null)) return null;
  return money(o.lines.reduce((s, l) => s + cents(l.unit_cost!) * l.quantity, 0));
}

export function purchaseOrderSummaryView(o: PurchaseOrderRow): PurchaseOrderSummary {
  return {
    id: o.id,
    number: o.number,
    supplier: supplierSummary(o.supplier_id),
    status: o.status,
    fully_received: fullyReceived(o),
    created_by: o.created_by,
    created_at: o.created_at,
    submitted_at: o.submitted_at,
    approved_at: o.approved_at,
    closed_at: o.closed_at,
    ordered_value: orderedValue(o),
  };
}

export function deliveryLineView(l: DeliveryRow["lines"][number]): DeliveryLine {
  const b = byId(db.batches, l.batch_id);
  return {
    id: l.id,
    order_line_id: l.order_line_id,
    medicine: medicineRef(b?.medicine_id ?? ""),
    batch_id: l.batch_id,
    batch_number: b?.batch_number ?? "",
    expiry_date: b?.expiry_date ?? "",
    quantity: l.quantity,
    unit_cost: l.unit_cost,
  };
}

export function purchaseOrderView(o: PurchaseOrderRow): PurchaseOrder {
  const deliveries = db.deliveries
    .filter((d) => d.order_id === o.id)
    .sort((a, b) => a.received_at.localeCompare(b.received_at));
  const got = receivedByLine(o.id);
  const arrivals = deliveries.flatMap((d) => d.lines);
  const receivedValue = arrivals.some((l) => l.unit_cost === null)
    ? null
    : money(arrivals.reduce((s, l) => s + cents(l.unit_cost!) * l.quantity, 0));
  return {
    ...purchaseOrderSummaryView(o),
    note: o.note,
    rejection_reason: o.rejection_reason,
    approved_by: o.approved_by,
    closed_by: o.closed_by,
    close_reason: o.close_reason,
    received_value: receivedValue,
    lines: o.lines.map((l) => {
      const received = got.get(l.id) ?? 0;
      return {
        id: l.id,
        medicine: medicineRef(l.medicine_id),
        quantity: l.quantity,
        unit_cost: l.unit_cost,
        received,
        // Only an approved order still expects anything.
        outstanding: o.status === "approved" ? Math.max(0, l.quantity - received) : 0,
        deliveries: deliveries.flatMap((d) =>
          d.lines
            .filter((x) => x.order_line_id === l.id)
            .map((x) => {
              const b = byId(db.batches, x.batch_id);
              return {
                delivery_number: d.number,
                challan_number: d.challan_number,
                batch_id: x.batch_id,
                batch_number: b?.batch_number ?? "",
                expiry_date: b?.expiry_date ?? "",
                quantity: x.quantity,
                unit_cost: x.unit_cost,
                received_at: d.received_at,
              };
            }),
        ),
      };
    }),
    deliveries: deliveries.map((d) => ({
      id: d.id,
      number: d.number,
      challan_number: d.challan_number,
      note: d.note,
      received_by: d.received_by,
      received_at: d.received_at,
      lines: d.lines.map(deliveryLineView),
    })),
  };
}

/* ------------------------------------------------ follow-ups and referrals */

/** A consultation whose current version asks the patient back on `follow_up_date`. */
export function followUpView(c: ConsultationRow, onDay?: string): FollowUp {
  const a = byId(db.appointments, c.appointment_id)!;
  const date = c.versions[c.versions.length - 1].follow_up_date!;
  const f = followUpOf(c.id, date, onDay);
  return {
    consultation_id: c.id,
    patient: patientRef(a.patient_id),
    doctor: doctorRef(a.doctor_id),
    visit_date: a.queue_date,
    follow_up_date: date,
    state: f.state,
    appointment: f.appointment ? appointmentView(f.appointment) : null,
  };
}

function referralBase(r: ReferralRow) {
  return {
    id: r.id,
    consultation_id: r.consultation_id,
    patient: patientRef(r.patient_id),
    from_doctor: doctorRef(r.from_doctor_id),
    to_department: departmentRef(r.to_department_id),
    to_doctor: r.to_doctor_id ? doctorRef(r.to_doctor_id) : null,
    urgency: r.urgency,
    referred_at: r.referred_at,
  };
}

export function referralListedView(r: ReferralRow): ReferralListed {
  const s = referralStateOf(r);
  return { ...referralBase(r), state: s.state, appointment: s.appointment ? appointmentView(s.appointment) : null };
}

export function referralView(r: ReferralRow): Referral {
  return { ...referralBase(r), reason: r.reason, referred_by: r.referred_by, cancellation: r.cancellation };
}

/* --------------------------------------------- prescription templates */

export function prescriptionTemplateView(t: PrescriptionTemplateRow): PrescriptionTemplate {
  const items = t.items.map(({ id: _id, medicine_id, ...item }, position) => ({
    ...item,
    position,
    medicine: medicineRef(medicine_id),
    medicine_active: byId(db.medicines, medicine_id)?.is_active ?? false,
  }));
  return {
    id: t.id,
    name: t.name,
    notes: t.notes,
    usable: items.every((i) => i.medicine_active),
    items,
    created_at: t.created_at,
    updated_at: t.updated_at,
  };
}

/* ------------------------------------------- certificates and letters */

function issuedBase(d: CertificateRow | ReferralLetterRow) {
  return {
    id: d.id,
    number: d.number,
    consultation_id: d.consultation_id,
    patient: patientRef(d.patient_id),
    doctor: doctorRef(d.doctor_id),
    diagnosis: d.diagnosis,
    issued_by: d.issued_by,
    issued_at: d.issued_at,
    cancellation: d.cancellation,
  };
}

export function certificateView(c: CertificateRow): Certificate {
  return { ...issuedBase(c), kind: c.kind, unfit_from: c.unfit_from, unfit_until: c.unfit_until, fit_from: c.fit_from, remarks: c.remarks };
}

export function referralLetterView(l: ReferralLetterRow): ReferralLetter {
  return { ...issuedBase(l), referred_to: l.referred_to, urgency: l.urgency, reason: l.reason, clinical_summary: l.clinical_summary };
}

/* ---------------------------------------------------- supplier accounts */

export function supplierInvoiceView(i: SupplierInvoiceRow): SupplierInvoice {
  const deliveries = i.delivery_ids
    .map((id) => byId(db.deliveries, id))
    .filter((d): d is DeliveryRow => !!d)
    .map((d) => {
      const v = deliveryValueCents(d.id);
      return { id: d.id, number: d.number, challan_number: d.challan_number, received_at: d.received_at, value: v === null ? null : money(v) };
    });
  return {
    id: i.id,
    number: i.number,
    supplier: supplierSummary(i.supplier_id),
    invoice_number: i.invoice_number,
    invoice_date: i.invoice_date,
    due_date: i.due_date,
    amount: i.amount,
    note: i.note,
    deliveries,
    deliveries_value:
      deliveries.length && deliveries.every((d) => d.value !== null) ? money(deliveries.reduce((s, d) => s + cents(d.value!), 0)) : null,
    recorded_by: i.recorded_by,
    recorded_at: i.recorded_at,
    cancellation: i.cancellation,
  };
}

export function supplierPaymentView(p: SupplierPaymentRow): SupplierPayment {
  const { supplier_id, ...rest } = p;
  return { ...rest, supplier: supplierSummary(supplier_id) };
}

export function supplierReturnView(r: SupplierReturnRow): SupplierReturn {
  const lines = r.lines.map((l) => {
    const d = db.deliveries.find((x) => x.lines.some((y) => y.id === l.delivery_line_id));
    const arrival = d?.lines.find((y) => y.id === l.delivery_line_id);
    const b = arrival ? byId(db.batches, arrival.batch_id) : undefined;
    return {
      delivery_line_id: l.delivery_line_id,
      delivery_number: d?.number ?? "",
      medicine: medicineRef(b?.medicine_id ?? ""),
      batch_id: b?.id ?? "",
      batch_number: b?.batch_number ?? "",
      expiry_date: b?.expiry_date ?? "",
      quantity: l.quantity,
      unit_credit: l.unit_credit,
      credit: money(cents(l.unit_credit) * l.quantity),
    };
  });
  return {
    id: r.id,
    number: r.number,
    supplier: supplierSummary(r.supplier_id),
    reason: r.reason,
    note: r.note,
    returned_by: r.returned_by,
    returned_at: r.returned_at,
    lines,
    credit: money(returnCreditCents(r)),
  };
}

export function supplierAccountView(supplierId: string): SupplierAccount {
  const a = supplierAccount(supplierId);
  return {
    supplier: supplierSummary(supplierId),
    as_of: a.today,
    invoiced: money(a.invoiced),
    paid: money(a.paid),
    credited: money(a.credited),
    balance: money(a.balance),
    overdue: money(a.overdue),
    invoices: a.invoices.map((i) => {
      const open = a.open.get(i.id) ?? 0;
      return { ...supplierInvoiceView(i), open_amount: money(open), days_overdue: open > 0 ? Math.max(0, daysBetween(i.due_date, a.today)) : 0 };
    }),
    payments: a.payments.map(supplierPaymentView),
    returns: a.returns.map(supplierReturnView),
  };
}

/** As the backend: remaining is prescribed minus dispensed, even after a cancellation. */
export function dispensingStatusView(rx: PrescriptionRow): DispensingStatus {
  return {
    prescription_id: rx.id,
    prescription_status: rx.status,
    lines: rx.items.map((i, position) => {
      const dispensed = dispensedSoFar(i.id);
      return {
        prescription_item_id: i.id,
        position,
        medicine: medicineRef(i.medicine_id),
        prescribed: i.quantity,
        dispensed,
        remaining: i.quantity - dispensed,
      };
    }),
    dispensations: db.dispensations
      .filter((d) => d.prescription_id === rx.id)
      .sort((a, b) => a.dispensed_at.localeCompare(b.dispensed_at))
      .map(dispensationView),
  };
}

/* ------------------------------------------------------ patient chart */

export function vitalSignsView(r: VitalSignsRow): VitalSigns {
  let bmi: number | null = null;
  if (r.weight_kg != null && r.height_cm != null) {
    const m = r.height_cm / 100;
    bmi = Math.round((r.weight_kg / (m * m)) * 10) / 10;
  }
  return { ...r, bmi, entered_in_error: r.withdrawal !== null };
}
