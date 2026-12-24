/**
 * Row types and the in-memory store of the mock API.
 *
 * Rows are the API types from src/api/types.ts with references kept as ids (so a renamed
 * patient shows the new name everywhere) and calculated fields left out (age, invoice
 * balance and status, stock totals). src/mocks/views.ts turns rows back into the exact
 * response shapes.
 */
import type {
  DischargeSummaryVersion,
  MedicationOrder,
  FluidEntry,
  WardNote,
  Deposit,
  DepositRefund,
  DoctorPayout,
  Admission,
  Bed,
  BedStay,
  Ward,
  AppointmentEvent,
  ImagingExam,
  ImagingOrder,
  ImagingOrderItem,
  ImagingReportVersion,
  LabOrder,
  LabOrderItem,
  LabResultVersion,
  LabTest,
  Appointment,
  AuditEvent,
  PaymentMethod,
  ReferralUrgency,
  VitalSigns,
  SmsMessage,
  Vaccine,
  VaccinationSchedule,
  VaccinationScheduleDose,
  Immunization,
  Consent,
  BirthRecord,
  DeathRecord,
  Attachment,
  CertificateKind,
  Day,
  SupplierReturnReason,
  Batch,
  ClinicalNote,
  ConsultationVersion,
  Department,
  HistoryCategory,
  HistoryVersion,
  CreditNote,
  PurchaseOrderStatus,
  Supplier,
  Instant,
  InvoiceLine,
  Invoice,
  Leave,
  Medicine,
  Money,
  Patient,
  ClaimAdjustment,
  PayerPayment,
  PayerRefund,
  Payer,
  Payment,
  Permission,
  Policy,
  PersonRef,
  Prescription,
  PrescriptionItem,
  Refund,
  Role,
  SafetyWarning,
  Service,
  ServiceCategory,
  Specialization,
  Staff,
  StockMovement,
  User,
  Uuid,
} from "@/api/types";

export interface UserRow extends Omit<User, "roles"> {
  password: string;
  role_ids: Uuid[];
  /** Two-factor login (guide 3.1): base32 secret, set from set-up until turned off. */
  totp_secret?: string | null;
  /** The last code step used, so a code works once. */
  totp_last_step?: number | null;
  two_factor_enabled_at?: string | null;
  /** Unused recovery codes, `abcde-fghij` (the backend keeps digests). */
  recovery_codes?: string[];
}

export type RoleRow = Role;
export type DepartmentRow = Omit<Department, "head">;
export type SpecializationRow = Specialization;

export interface DoctorProfileRow {
  medical_registration_number: string;
  qualifications: string | null;
  bio: string | null;
  specialization_ids: Uuid[];
  department_ids: Uuid[];
}

export interface StaffRow extends Omit<Staff, "department" | "user" | "doctor"> {
  department_id: Uuid | null;
  doctor: DoctorProfileRow | null;
}

export interface ScheduleBlockRow {
  id: Uuid;
  doctor_id: Uuid;
  weekday: number;
  start_time: string;
  end_time: string;
  slot_minutes: number;
  department_id: Uuid;
}

export interface LeaveRow extends Omit<Leave, "created_by" | "created_at"> {
  doctor_id: Uuid;
  created_at: Instant;
  created_by: PersonRef | null;
}

export type PatientRow = Omit<Patient, "age">;

export interface HistoryEntryRow {
  id: Uuid;
  patient_id: Uuid;
  /** The entry's, never changed by a revision. */
  category: HistoryCategory;
  created_at: Instant;
  versions: HistoryVersion[];
}

export interface AppointmentRow extends Omit<Appointment, "patient" | "doctor" | "department"> {
  patient_id: Uuid;
  doctor_id: Uuid;
  department_id: Uuid;
  events: AppointmentEvent[];
  /** Mock-only bookkeeping (queue order, seeding). The API doesn't send these. */
  checked_in_at: Instant | null;
  called_at: Instant | null;
  completed_at: Instant | null;
}

export interface ConsultationRow {
  id: Uuid;
  appointment_id: Uuid;
  created_at: Instant;
  signed_at: Instant | null;
  /** The account that opened it: the only one that may save, sign or prescribe. */
  author_id: Uuid;
  versions: ConsultationVersion[];
}

export type NoteRow = Omit<ClinicalNote, "corrected">;

export interface PrescriptionItemRow extends Omit<PrescriptionItem, "medicine"> {
  medicine_id: Uuid;
}

export interface PrescriptionRow extends Omit<Prescription, "patient" | "doctor" | "items"> {
  items: PrescriptionItemRow[];
}

export interface ServiceRow extends Omit<Service, "doctor" | "department"> {
  doctor_id: Uuid | null;
  department_id: Uuid | null;
}

/** Revenue by category needs each line's category; "medicines" for pharmacy lines. */
export interface InvoiceLineRow extends InvoiceLine {
  category: ServiceCategory | "medicines";
  /** The doctor whose own service it bills, and their share in money, fixed at issue. */
  doctor_id: Uuid | null;
  doctor_share: Money | null;
}

/** Calculated from payments, refunds, returns, credit notes and claims (src/mocks/domain.ts). */
type InvoiceCalculated =
  | "patient"
  | "items"
  | "paid"
  | "refunded"
  | "balance"
  | "status"
  | "payments"
  | "returned"
  | "credited"
  | "covered"
  | "payer_due"
  | "claims"
  | "credit_notes";

export interface InvoiceRow extends Omit<Invoice, InvoiceCalculated> {
  patient_id: Uuid;
  items: InvoiceLineRow[];
}

export type PaymentRow = Omit<Payment, "refunded" | "refundable" | "refunds">;

/** The API shows refunds by `number`; the id is the mock's own key (audit log). */
export interface RefundRow extends Refund {
  id: Uuid;
  payment_id: Uuid;
  /** Set when a credit note gave this money back. */
  credit_note_id?: Uuid | null;
  /** Set when a medicine return gave this money back. */
  medicine_return_id?: Uuid | null;
}

/** Calculated: refunds (from RefundRow.credit_note_id). */
export interface CreditNoteRow extends Omit<CreditNote, "refunds"> {
  patient_id: Uuid;
}

/** Totals are calculated from payments and refunds with this `cash_shift_id`. */
export interface CashShiftRow {
  id: Uuid;
  number: string;
  cashier: PersonRef;
  opening_float: Money;
  opened_at: Instant;
  closing: {
    counted: Money;
    expected: Money;
    difference: Money;
    reason: string | null;
    closed_by: PersonRef;
    closed_at: Instant;
  } | null;
}

export type MedicineRow = Medicine;

export interface BatchRow extends Omit<Batch, "medicine" | "expired"> {
  medicine_id: Uuid;
}

export interface MovementRow extends StockMovement {
  medicine_id: Uuid;
}

export interface DispensationRow {
  id: Uuid;
  /** Null for over-the-counter sales and ward supplies. */
  prescription_id: Uuid | null;
  patient_id: Uuid;
  admission_id: Uuid | null;
  dispensed_by: PersonRef;
  dispensed_at: Instant;
  override_reason: string | null;
  overridden_warnings: SafetyWarning[] | null;
  lines: {
    /** The line id a return names. */
    id: Uuid;
    prescription_item_id: Uuid | null;
    /** For ward supplies: the stay's order it was sent for. */
    medication_order_id: Uuid | null;
    medicine_id: Uuid;
    batch_id: Uuid;
    quantity: number;
    unit_price: Money;
  }[];
  invoice_id: Uuid;
}

/** A patient giving medicines back (backend `MedicineReturn`, `RT-000001`). */
export interface MedicineReturnRow {
  id: Uuid;
  number: string;
  dispensation_id: Uuid;
  invoice_id: Uuid;
  lines: { dispensation_item_id: Uuid; quantity: number; unit_price: Money; amount: Money; resellable: boolean }[];
  amount: Money;
  reason: string;
  returned_by: PersonRef;
  returned_at: Instant;
}

export type SupplierRow = Supplier;

export interface PurchaseOrderRow {
  id: Uuid;
  number: string;
  supplier_id: Uuid;
  status: PurchaseOrderStatus;
  note: string | null;
  created_by: PersonRef;
  created_at: Instant;
  submitted_at: Instant | null;
  approved_by: PersonRef | null;
  approved_at: Instant | null;
  closed_by: PersonRef | null;
  closed_at: Instant | null;
  close_reason: string | null;
  rejection_reason: string | null;
  lines: { id: Uuid; medicine_id: Uuid; quantity: number; unit_cost: Money | null }[];
}

export interface DeliveryRow {
  id: Uuid;
  number: string;
  order_id: Uuid;
  challan_number: string;
  note: string | null;
  received_by: PersonRef;
  received_at: Instant;
  lines: { id: Uuid; order_line_id: Uuid; batch_id: Uuid; quantity: number; unit_cost: Money | null }[];
}

export interface SupplierInvoiceRow {
  id: Uuid;
  number: string;
  supplier_id: Uuid;
  invoice_number: string;
  invoice_date: string;
  due_date: string;
  amount: Money;
  note: string | null;
  delivery_ids: Uuid[];
  recorded_by: PersonRef;
  recorded_at: Instant;
  cancellation: { reason: string; cancelled_by: PersonRef; cancelled_at: Instant } | null;
}

export interface SupplierPaymentRow {
  id: Uuid;
  number: string;
  supplier_id: Uuid;
  amount: Money;
  method: PaymentMethod;
  reference: string | null;
  note: string | null;
  cash_shift_id: Uuid | null;
  paid_by: PersonRef;
  paid_at: Instant;
  reversal: { reason: string; reversed_by: PersonRef; reversed_at: Instant; cash_shift_id: Uuid | null } | null;
}

export interface SupplierReturnRow {
  id: Uuid;
  number: string;
  supplier_id: Uuid;
  reason: SupplierReturnReason;
  note: string | null;
  returned_by: PersonRef;
  returned_at: Instant;
  lines: { delivery_line_id: Uuid; quantity: number; unit_credit: Money }[];
}

export interface ReferralRow {
  id: Uuid;
  consultation_id: Uuid;
  patient_id: Uuid;
  from_doctor_id: Uuid;
  to_department_id: Uuid;
  to_doctor_id: Uuid | null;
  urgency: ReferralUrgency;
  reason: string;
  referred_by: PersonRef;
  referred_at: Instant;
  cancellation: { reason: string; cancelled_by: PersonRef; cancelled_at: Instant } | null;
}

interface IssuedDocumentRow {
  id: Uuid;
  number: string;
  consultation_id: Uuid;
  patient_id: Uuid;
  doctor_id: Uuid;
  /** Copied from the consultation when issued. */
  diagnosis: string | null;
  issued_by: PersonRef;
  issued_at: Instant;
  cancellation: { reason: string; cancelled_by: PersonRef; cancelled_at: Instant } | null;
}

export interface CertificateRow extends IssuedDocumentRow {
  kind: CertificateKind;
  unfit_from: Day | null;
  unfit_until: Day | null;
  fit_from: Day | null;
  remarks: string | null;
}

export interface ReferralLetterRow extends IssuedDocumentRow {
  referred_to: string;
  urgency: ReferralUrgency;
  reason: string;
  clinical_summary: string | null;
}

export interface PrescriptionTemplateRow {
  id: Uuid;
  /** The user (not staff) who owns it: nobody else sees it. */
  owner_id: Uuid;
  name: string;
  notes: string | null;
  /** In order; their `id` isn't shown (the API numbers them by position). */
  items: PrescriptionItemRow[];
  created_at: Instant;
  updated_at: Instant;
}

export type VitalSignsRow = Omit<VitalSigns, "bmi" | "entered_in_error">;

export type VaccineRow = Vaccine;

export interface VaccinationScheduleRow extends Omit<VaccinationSchedule, "doses"> {
  doses: (Omit<VaccinationScheduleDose, "vaccine"> & { vaccine_id: Uuid })[];
}

export interface ImmunizationRow extends Omit<Immunization, "vaccine" | "entered_in_error"> {
  vaccine_id: Uuid;
}

export interface ConsentRow extends Omit<Consent, "status" | "explained_by"> {
  explained_by_id: Uuid | null;
}

export interface BirthRecordRow extends Omit<BirthRecord, "attended_by"> {
  attended_by_id: Uuid | null;
}

export interface DeathRecordRow extends Omit<DeathRecord, "certified_by"> {
  certified_by_id: Uuid;
}

/** The row; the bytes live in memory only (handlers/attachments.ts), never in sessionStorage. */
export type AttachmentRow = Attachment;

export interface SmsRow extends SmsMessage {
  patient_id: Uuid;
}

export type AuditRow = AuditEvent;

/** A lab test; billed at its own laboratory service (`service_id`). */
export interface LabTestRow extends Omit<LabTest, "service"> {
  service_id: Uuid;
}

/** One test on an order, with every result version (the views pick what a reader sees). */
export interface LabItemRow extends Omit<LabOrderItem, "lab_test" | "result"> {
  lab_test_id: Uuid;
  versions: LabResultVersion[];
}

export interface LabOrderRow
  extends Omit<LabOrder, "patient" | "ordering_doctor" | "invoice" | "items"> {
  patient_id: Uuid;
  /** The ordering doctor's staff id (from the consultation or the stay); null for referrals. */
  doctor_id: Uuid | null;
  invoice_id: Uuid | null;
  items: LabItemRow[];
}

export interface ImagingExamRow extends Omit<ImagingExam, "service"> {
  service_id: Uuid;
}

export interface ImagingItemRow extends Omit<ImagingOrderItem, "exam" | "report"> {
  exam_id: Uuid;
  versions: ImagingReportVersion[];
}

export interface ImagingOrderRow
  extends Omit<ImagingOrder, "patient" | "ordering_doctor" | "invoice" | "items"> {
  patient_id: Uuid;
  doctor_id: Uuid | null;
  invoice_id: Uuid | null;
  items: ImagingItemRow[];
}

export type PayerRow = Payer;
/** Figures are calculated from the adjustments, refunds and payer payments. */
export interface ClaimRow {
  id: Uuid;
  number: string;
  invoice_id: Uuid;
  payer_id: Uuid;
  /** As they were when the claim was made. */
  member_number: string;
  cover_percent: string;
  policy_set_by_id: Uuid | null;
  approval_reference: string | null;
  amount: Money;
  claimed_by: PersonRef;
  claimed_at: Instant;
  adjustments: ClaimAdjustment[];
  refunds: PayerRefund[];
}
export interface PayerPaymentRow extends Omit<PayerPayment, "payer" | "claims"> {
  payer_id: Uuid;
  lines: { claim_id: Uuid; amount: Money }[];
}
export type PolicyRow = Omit<Policy, "payer"> & { payer_id: Uuid };

/** What a doctor was paid: every share earned until then (guide 3.9). */
export interface DoctorPayoutRow extends Omit<DoctorPayout, "doctor" | "lines"> {
  doctor_id: Uuid;
  lines: { invoice_item_id: Uuid; share: Money }[];
}

export type WardRow = Omit<Ward, "beds">;

export interface BedRow extends Omit<Bed, "daily_charge"> {
  service_id: Uuid;
}

/** A ward medicine order; `active` and `supplied` are worked out. */
export type MedicationOrderRow = Omit<MedicationOrder, "admission_id" | "medicine" | "doctor" | "active" | "supplied"> & {
  medicine_id: Uuid;
  doctor_id: Uuid;
};

/** The patient is in a bed while its last stay has no `ended_at`. */
export interface AdmissionRow extends Omit<Admission, "patient" | "doctor" | "bed" | "stays"> {
  patient_id: Uuid;
  doctor_id: Uuid;
  stays: (Omit<BedStay, "bed"> & { bed_id: Uuid })[];
  /** Oldest first, like the refunds. */
  deposits: Deposit[];
  deposit_refunds: DepositRefund[];
  /** Oldest first, both. */
  notes: Omit<WardNote, "corrected">[];
  fluids: Omit<FluidEntry, "intake">[];
  orders: MedicationOrderRow[];
  summary: { id: Uuid; versions: DischargeSummaryVersion[] } | null;
}

/* ------------------------------------------------------------------ auth */

export interface AccessTokenRow {
  user_id: Uuid;
  family: string;
  expires_at: number;
}

export interface RefreshTokenRow {
  user_id: Uuid;
  family: string;
  used: boolean;
  expires_at: number;
}

export interface AuthStore {
  access: Record<string, AccessTokenRow>;
  refresh: Record<string, RefreshTokenRow>;
  /** The backend's TWO_FACTOR_REQUIRED; `__mockApi.requireTwoFactor(true)` turns it on. */
  twoFactorRequired?: boolean;
}

/* ----------------------------------------------------------------- store */

export interface Store {
  /** The hospital day the seed was built for. */
  seededFor: string;
  permissions: Permission[];
  roles: RoleRow[];
  users: UserRow[];
  departments: DepartmentRow[];
  specializations: SpecializationRow[];
  staff: StaffRow[];
  schedule: ScheduleBlockRow[];
  leaves: LeaveRow[];
  patients: PatientRow[];
  history: HistoryEntryRow[];
  appointments: AppointmentRow[];
  consultations: ConsultationRow[];
  notes: NoteRow[];
  prescriptions: PrescriptionRow[];
  services: ServiceRow[];
  invoices: InvoiceRow[];
  payments: PaymentRow[];
  refunds: RefundRow[];
  creditNotes: CreditNoteRow[];
  medicineReturns: MedicineReturnRow[];
  suppliers: SupplierRow[];
  purchaseOrders: PurchaseOrderRow[];
  deliveries: DeliveryRow[];
  supplierInvoices: SupplierInvoiceRow[];
  supplierPayments: SupplierPaymentRow[];
  supplierReturns: SupplierReturnRow[];
  referrals: ReferralRow[];
  certificates: CertificateRow[];
  referralLetters: ReferralLetterRow[];
  prescriptionTemplates: PrescriptionTemplateRow[];
  vitalSigns: VitalSignsRow[];
  sms: SmsRow[];
  vaccines: VaccineRow[];
  vaccinationSchedules: VaccinationScheduleRow[];
  immunizations: ImmunizationRow[];
  consents: ConsentRow[];
  births: BirthRecordRow[];
  deaths: DeathRecordRow[];
  attachments: AttachmentRow[];
  labTests: LabTestRow[];
  labOrders: LabOrderRow[];
  imagingExams: ImagingExamRow[];
  imagingOrders: ImagingOrderRow[];
  wards: WardRow[];
  beds: BedRow[];
  admissions: AdmissionRow[];
  cashShifts: CashShiftRow[];
  doctorPayouts: DoctorPayoutRow[];
  payers: PayerRow[];
  policies: PolicyRow[];
  claims: ClaimRow[];
  payerPayments: PayerPaymentRow[];
  medicines: MedicineRow[];
  batches: BatchRow[];
  movements: MovementRow[];
  dispensations: DispensationRow[];
  audit: AuditRow[];
  counters: {
    patient: number;
    employee: number;
    invoice: number;
    receipt: number;
    refund: number;
    creditNote: number;
    medicineReturn: number;
    purchaseOrder: number;
    delivery: number;
    supplierInvoice: number;
    supplierPayment: number;
    supplierReturn: number;
    certificate: number;
    referralLetter: number;
    shift: number;
    birth: number;
    death: number;
    labOrder: number;
    imagingOrder: number;
    admission: number;
    deposit: number;
    depositRefund: number;
    payout: number;
    claim: number;
    payerPayment: number;
    payerRefund: number;
  };
}

export function emptyStore(): Store {
  return {
    seededFor: "",
    permissions: [],
    roles: [],
    users: [],
    departments: [],
    specializations: [],
    staff: [],
    schedule: [],
    leaves: [],
    patients: [],
    history: [],
    appointments: [],
    consultations: [],
    notes: [],
    prescriptions: [],
    services: [],
    invoices: [],
    payments: [],
    refunds: [],
    creditNotes: [],
    medicineReturns: [],
    suppliers: [],
    purchaseOrders: [],
    deliveries: [],
    supplierInvoices: [],
    supplierPayments: [],
    supplierReturns: [],
    referrals: [],
    certificates: [],
    referralLetters: [],
    prescriptionTemplates: [],
    vitalSigns: [],
    sms: [],
    vaccines: [],
    vaccinationSchedules: [],
    immunizations: [],
    consents: [],
    births: [],
    deaths: [],
    attachments: [],
    labTests: [],
    labOrders: [],
    imagingExams: [],
    imagingOrders: [],
    wards: [],
    beds: [],
    admissions: [],
    cashShifts: [],
    doctorPayouts: [],
    payers: [],
    policies: [],
    claims: [],
    payerPayments: [],
    medicines: [],
    batches: [],
    movements: [],
    dispensations: [],
    audit: [],
    counters: { patient: 0, employee: 0, invoice: 0, receipt: 0, refund: 0, creditNote: 0, medicineReturn: 0, purchaseOrder: 0, delivery: 0, supplierInvoice: 0, supplierPayment: 0, supplierReturn: 0, certificate: 0, referralLetter: 0, shift: 0, birth: 0, death: 0, labOrder: 0, imagingOrder: 0, admission: 0, deposit: 0, depositRefund: 0, payout: 0, claim: 0, payerPayment: 0, payerRefund: 0 },
  };
}

/** The live store. Mutated in place by the seed and by handlers. */
export const db: Store = emptyStore();

export const auth: AuthStore = { access: {}, refresh: {} };

/** Replaces the store's contents in place (keeps the `db` binding stable). */
export function replaceStore(next: Store) {
  Object.assign(db, next);
}
