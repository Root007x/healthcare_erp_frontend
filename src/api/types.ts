/**
 * Domain types written from frontend-guide.md. When the backend's openapi.json is at hand,
 * run `npm run api:types` and reconcile these against src/api/schema.d.ts.
 * Ids are UUID strings; money is a decimal string ("250.00"); days are "YYYY-MM-DD";
 * instants are ISO 8601 with the hospital's offset.
 */

export type Uuid = string;
export type Money = string;
export type Day = string;
export type Instant = string;

export interface Page<T> {
  items: T[];
  total: number;
}

export interface PersonRef {
  id: Uuid;
  full_name: string | null;
  email?: string;
}

/* ---------- Auth and accounts ---------- */

export interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
  expires_in: number;
}

/** `POST /auth/login` when the account has two-factor login on (guide 3.1). */
export interface TwoFactorChallenge {
  two_factor_required: true;
  /** Send back with the code to `POST /auth/login/2fa`. Never keep it past the page. */
  challenge: string;
  /** Seconds left to send the code. */
  expires_in: number;
}

export type LoginResult = TokenPair | TwoFactorChallenge;

/** `GET /auth/2fa`. */
export interface TwoFactorStatus {
  enabled: boolean;
  enabled_at: Instant | null;
  /** Unused recovery codes (0 while off). */
  recovery_codes_left: number;
  /** Whether the hospital requires it for staff. */
  required: boolean;
}

/** `POST /auth/2fa/setup`. */
export interface TwoFactorSetup {
  /** Base32, to type into the app by hand. */
  secret: string;
  otpauth_uri: string;
  /** The QR code to scan, as an inline SVG. */
  qr_svg: string;
}

/** `POST /auth/2fa/enable` and `/recovery-codes`: shown once only. */
export interface RecoveryCodes {
  codes: string[];
}

export interface RoleRef {
  id: Uuid;
  name: string;
}

export interface CurrentUser {
  id: Uuid;
  email: string;
  full_name: string | null;
  roles: RoleRef[];
  is_active: boolean;
  email_verified: boolean;
  /** Whether sign-in also needs an app code. */
  two_factor_enabled: boolean;
  created_at: Instant;
  permissions: string[];
}

export type User = Omit<CurrentUser, "permissions">;

export interface Role {
  id: Uuid;
  name: string;
  description: string | null;
  permissions: string[];
  is_system: boolean;
}

export interface Permission {
  code: string;
  description: string;
}

/* ---------- Structure and staff ---------- */

export interface Department {
  id: Uuid;
  name: string;
  code: string;
  description: string | null;
  location: string | null;
  phone: string | null;
  head_staff_id: Uuid | null;
  head?: { id: Uuid; full_name: string } | null;
  is_active: boolean;
}

export interface DepartmentRef {
  id: Uuid;
  name: string;
  code?: string;
}

export interface Specialization {
  id: Uuid;
  name: string;
  description: string | null;
  is_active: boolean;
}

export type StaffType =
  | "doctor"
  | "nurse"
  | "receptionist"
  | "pharmacist"
  | "accountant"
  | "lab_technician"
  | "administrator"
  | "other";

export type EmploymentType = "full_time" | "part_time" | "visiting";

export interface DoctorProfile {
  medical_registration_number: string;
  qualifications: string | null;
  bio: string | null;
  specializations: { id: Uuid; name: string }[];
  departments: DepartmentRef[];
}

export interface Staff {
  id: Uuid;
  employee_number: string;
  full_name: string;
  staff_type: StaffType;
  employment_type: EmploymentType;
  designation: string | null;
  phone: string | null;
  email: string | null;
  department: DepartmentRef | null;
  hire_date: Day | null;
  is_active: boolean;
  /** The linked account, if any (backend `StaffPublic` gives only its id). */
  user_id: Uuid | null;
  doctor: DoctorProfile | null;
  created_at: Instant;
  updated_at: Instant;
}

/** The doctor directory, `GET /doctors` (backend `DoctorPublic`): active doctors only. */
export interface Doctor {
  id: Uuid;
  employee_number: string;
  full_name: string;
  designation: string | null;
  qualifications: string | null;
  specializations: { id: Uuid; name: string }[];
  departments: DepartmentRef[];
}

export interface DoctorRef {
  id: Uuid;
  full_name: string;
}

export interface ScheduleBlock {
  id?: Uuid;
  weekday: number;
  start_time: string;
  end_time: string;
  slot_minutes: number;
  department: DepartmentRef;
}

export interface Schedule {
  doctor_id?: Uuid;
  timezone: string;
  blocks: ScheduleBlock[];
}

export interface Leave {
  id: Uuid;
  start_date: Day;
  end_date: Day;
  reason: string | null;
  created_at?: Instant;
  created_by?: PersonRef | null;
}

export interface LeaveClash {
  id: Uuid;
  patient_number: string;
  queue_date: Day;
  start_at: Instant;
}

/* ---------- Patients ---------- */

export type Sex = "male" | "female" | "other" | "unknown";
export type BloodGroup = "A+" | "A-" | "B+" | "B-" | "AB+" | "AB-" | "O+" | "O-";

export interface Patient {
  id: Uuid;
  patient_number: string;
  full_name: string;
  sex: Sex;
  date_of_birth: Day | null;
  dob_is_estimated: boolean;
  age: number | null;
  blood_group: BloodGroup | null;
  phone: string | null;
  email: string | null;
  national_id: string | null;
  address: string | null;
  emergency_contact_name: string | null;
  emergency_contact_relationship: string | null;
  emergency_contact_phone: string | null;
  /** Text reminders by SMS (guide 3.2); default true. */
  sms_reminders: boolean;
  /** Set when this record was a duplicate merged into another: open that one instead. */
  merged_into: PatientSummary | null;
  merged_at: Instant | null;
  merged_by: PersonRef | null;
  created_at: Instant;
  updated_at?: Instant;
}

/** The least that names a patient: what pickers hand on once someone is chosen. */
export interface PatientRef {
  id: Uuid;
  patient_number: string;
  full_name: string;
}

/**
 * How the API embeds a patient in appointments, queues, consultations, prescriptions,
 * invoices and balances (backend `PatientSummary`): enough to tell patients apart.
 * Pass it whole to `<PatientIdentity>`, which shows sex and age from it.
 */
export interface PatientSummary extends PatientRef {
  sex: Sex;
  date_of_birth: Day | null;
  phone: string | null;
}

/** A likely duplicate in a registration 409 (`body.matches`), also a `PatientSummary`. */
export type PatientMatch = PatientSummary;

/* ---------- Appointments ---------- */

export type AppointmentStatus =
  | "scheduled"
  | "checked_in"
  | "in_consultation"
  | "completed"
  | "cancelled"
  | "no_show";

export type AppointmentKind = "scheduled" | "walk_in";

export type AppointmentEventType =
  | "booked"
  | "walked_in"
  | "rescheduled"
  | "cancelled"
  | "checked_in"
  | "called"
  | "completed"
  | "no_show"
  | "marked_urgent"
  | "urgency_cleared"
  | "returned_to_queue";

/** One step in an appointment's trail (backend `AppointmentEventPublic`). */
export interface AppointmentEvent {
  event: AppointmentEventType;
  at: Instant;
  actor: PersonRef | null;
  note: string | null;
  /** Set on `rescheduled`. */
  from_start_at: Instant | null;
  to_start_at: Instant | null;
}

export interface Appointment {
  id: Uuid;
  patient: PatientSummary;
  doctor: DoctorRef;
  department: DepartmentRef;
  kind: AppointmentKind;
  status: AppointmentStatus;
  queue_date: Day;
  start_at: Instant | null;
  end_at: Instant | null;
  queue_number: number | null;
  /** Called in before everyone else waiting (guide 3.4). */
  urgent: boolean;
  /** Called in but wasn't there: everyone else waiting is called first. */
  stepped_out_at: Instant | null;
  reason_for_visit: string | null;
  /** The consultation whose follow-up this visit is. */
  follow_up_of: Uuid | null;
  /** The referral this visit is for. */
  referral_id: Uuid | null;
  cancel_reason: string | null;
  created_at: Instant;
}

/**
 * `GET /appointments/{id}` only (backend `AppointmentDetail`): the appointment with its
 * trail. Lists, queues and the action endpoints return `Appointment`, without events,
 * so check-in, call and completion times are known only from here.
 */
export interface AppointmentDetail extends Appointment {
  events: AppointmentEvent[];
}

export interface Slot {
  start_at: Instant;
  end_at: Instant;
  department: DepartmentRef;
}

export interface Availability {
  doctor: DoctorRef;
  date: Day;
  timezone: string;
  slots: Slot[];
}

export interface Queue {
  doctor: DoctorRef;
  date: Day;
  waiting: Appointment[];
  in_consultation: Appointment | null;
  done: Appointment[];
}

/* ---------- Clinical ---------- */

export type ConsultationStatus = "draft" | "signed";
export type DiagnosisKind = "primary" | "secondary" | "provisional";

export interface Diagnosis {
  kind: DiagnosisKind;
  description: string;
  icd10_code: string | null;
}

export interface ConsultationContent {
  chief_complaint: string;
  symptoms: string | null;
  examination: string | null;
  assessment_plan: string | null;
  diagnoses: Diagnosis[];
  follow_up_date: Day | null;
  follow_up_instructions: string | null;
}

export interface ConsultationVersion extends ConsultationContent {
  version: number;
  status: ConsultationStatus;
  recorded_by: PersonRef;
  recorded_at: Instant;
  change_reason: string | null;
}

/** A consultation as it stands now (backend `ConsultationPublic`): what writes return. */
export interface Consultation {
  id: Uuid;
  appointment_id: Uuid;
  patient: PatientSummary;
  doctor: DoctorRef;
  signed_at: Instant | null;
  created_at: Instant;
  version_count: number;
  /** The latest version. */
  current: ConsultationVersion;
}

/** What the reads return (backend `ConsultationDetail`): every version, oldest first. */
export interface ConsultationDetail extends Consultation {
  versions: ConsultationVersion[];
}

/** A line in a patient's list of consultations (backend `ConsultationSummary`). */
export interface ConsultationSummary {
  id: Uuid;
  /** The appointment's hospital day. */
  visit_date: Day;
  doctor: DoctorRef;
  status: ConsultationStatus;
  /** The description of the current version's primary diagnosis, if any. */
  primary_diagnosis: string | null;
  created_at: Instant;
}

export type NoteKind = "doctor_note" | "nursing_note" | "progress_note";

export interface ClinicalNote {
  id: Uuid;
  consultation_id: Uuid;
  kind: NoteKind;
  text: string;
  author: PersonRef;
  created_at: Instant;
  corrects_note_id: Uuid | null;
  corrected: boolean;
}

export type HistoryCategory =
  | "allergy"
  | "chronic_condition"
  | "past_surgery"
  | "current_medication"
  | "family_history"
  | "immunization"
  | "other";

export type HistoryStatus = "active" | "resolved" | "entered_in_error";
export type Severity = "mild" | "moderate" | "severe" | "life_threatening";

export interface HistoryVersion {
  version: number;
  title: string;
  details: string | null;
  severity: Severity | null;
  status: HistoryStatus;
  onset_date: Day | null;
  recorded_by: PersonRef;
  recorded_at: Instant;
  change_reason: string | null;
}

/** An entry as it stands now (backend `HistoryEntryPublic`). The category never changes. */
export interface HistoryEntry {
  id: Uuid;
  category: HistoryCategory;
  created_at: Instant;
  version_count: number;
  /** The latest version. */
  current: HistoryVersion;
}

/** `GET .../medical-history/{id}` (backend `HistoryEntryDetail`): every version, oldest first. */
export interface HistoryEntryDetail extends HistoryEntry {
  versions: HistoryVersion[];
}

/* ---------- Prescriptions ---------- */

export type Route =
  | "oral"
  | "sublingual"
  | "intravenous"
  | "intramuscular"
  | "subcutaneous"
  | "topical"
  | "inhaled"
  | "nasal"
  | "ophthalmic"
  | "otic"
  | "rectal"
  | "other";

export type PrescriptionStatus = "active" | "cancelled";

export type SafetyWarningKind = "allergy" | "duplicate_drug";

/**
 * A safety check that refused a prescription, sale or ward medicine order: a `409` with
 * `body.warnings`. Resend with `override_reason` only if the person confirms.
 */
export interface SafetyWarning {
  kind: SafetyWarningKind;
  message: string;
  medicine_ids: Uuid[];
  allergy_entry_id?: Uuid | null;
}

export interface PrescriptionItem {
  id: Uuid;
  medicine: MedicineRef;
  dose: string;
  route: Route;
  frequency: string;
  duration_days: number | null;
  quantity: number;
  instructions: string | null;
}

export interface Prescription {
  id: Uuid;
  consultation_id: Uuid;
  patient: PatientSummary;
  doctor: DoctorRef;
  status: PrescriptionStatus;
  items: PrescriptionItem[];
  notes: string | null;
  issued_by: PersonRef;
  issued_at: Instant;
  cancellation: { reason: string; cancelled_by: PersonRef; cancelled_at: Instant } | null;
  /** Why the doctor prescribed despite `overridden_warnings`. */
  override_reason: string | null;
  overridden_warnings: SafetyWarning[] | null;
}

/* ---------- Billing ---------- */

export type ServiceCategory =
  | "consultation"
  | "laboratory"
  | "imaging"
  | "procedure"
  | "bed"
  | "other";

export interface Service {
  id: Uuid;
  code: string;
  name: string;
  category: ServiceCategory;
  price: Money;
  doctor: DoctorRef | null;
  department: DepartmentRef | null;
  /** The doctor's percentage of what each bill for it is paid; only with `doctor`. */
  doctor_share_percent: string | null;
  is_active: boolean;
}

export type InvoiceStatus = "unpaid" | "partially_paid" | "awaiting_payer" | "paid" | "void";
/** `deposit` only comes from settling an admission: never offer it in a payment form. */
export type PaymentMethod =
  | "cash"
  | "card"
  | "mobile_banking"
  | "bank_transfer"
  | "other"
  | "deposit";

/** An invoice line (backend `InvoiceItemPublic`): a catalogue service or a dispensed medicine. */
export interface InvoiceLine {
  /** Names the line in a credit note. */
  id: Uuid;
  /** Order on the invoice, from 0; unique within the invoice. */
  position: number;
  service_id: Uuid | null;
  /** Set on lines for dispensed medicines. */
  medicine_id: Uuid | null;
  description: string;
  unit_price: Money;
  quantity: number;
  amount: Money;
}

/** Backend `RefundPublic`. It has no id; `number` is unique. */
export interface Refund {
  number: string;
  amount: Money;
  method: PaymentMethod;
  reason: string;
  /** The cash shift the cash came out of; null unless paid out in cash. */
  cash_shift_id: Uuid | null;
  refunded_by: PersonRef;
  refunded_at: Instant;
}

export interface Payment {
  id: Uuid;
  receipt_number: string;
  invoice_id: Uuid;
  amount: Money;
  method: PaymentMethod;
  reference: string | null;
  /** The cash shift the cash went into; null unless paid in cash. */
  cash_shift_id: Uuid | null;
  received_by: PersonRef;
  received_at: Instant;
  refunded: Money;
  refundable: Money;
  refunds: Refund[];
}

export interface Invoice {
  id: Uuid;
  number: string;
  patient: PatientSummary;
  appointment_id: Uuid | null;
  /** The hospital stay it was issued during. */
  admission_id: Uuid | null;
  /** The medicine handover this invoice bills, if any. */
  dispensation_id: Uuid | null;
  items: InvoiceLine[];
  subtotal: Money;
  discount_amount: Money;
  discount_reason: string | null;
  total: Money;
  /** Taken off for medicines the patient gave back. */
  returned: Money;
  /** Taken off by credit notes (not cancelled). */
  credited: Money;
  /** Billed to insurers and companies instead of the patient. */
  covered: Money;
  /** What insurers and companies still owe on it. */
  payer_due: Money;
  paid: Money;
  /** Includes money back from medicine returns and credit notes. */
  refunded: Money;
  /** What the patient still owes: total - returned - credited - covered - (paid - refunded). */
  balance: Money;
  status: InvoiceStatus;
  currency: string;
  issued_by: PersonRef;
  issued_at: Instant;
  /** Set once the invoice is void. */
  void: InvoiceVoid | null;
  payments: Payment[];
  claims: InvoiceClaim[];
  /** Oldest first, cancelled ones included. */
  credit_notes: CreditNote[];
}

export type CreditKind = "correction" | "discount" | "written_off";

/** Backend `CreditNotePublic` (guide 3.9). */
export interface CreditNote {
  id: Uuid;
  number: string;
  invoice_id: Uuid;
  /** Null: the bill as a whole. */
  invoice_item_id: Uuid | null;
  kind: CreditKind;
  amount: Money;
  reason: string;
  /** Money given back with it. */
  refunds: Refund[];
  issued_by: PersonRef;
  issued_at: Instant;
  cancellation: { reason: string; cancelled_by: PersonRef; cancelled_at: Instant } | null;
}

export type ClaimStatus = "open" | "settled" | "handed_back";
export type AdjustmentKind = "back_to_patient" | "written_off";

/** A claim as the invoice shows it (backend `InvoiceClaimPublic`). */
export interface InvoiceClaim {
  id: Uuid;
  number: string;
  payer: PayerSummary;
  member_number: string;
  cover_percent: string | null;
  approval_reference: string | null;
  amount: Money;
  handed_back: Money;
  written_off: Money;
  received: Money;
  refunded: Money;
  outstanding: Money;
  status: ClaimStatus;
  /** What the payer didn't pay, oldest first; taken-back ones included. */
  adjustments: ClaimAdjustment[];
  refunds: PayerRefund[];
  claimed_by: PersonRef;
  claimed_at: Instant;
}

/** Why, when and by whom something recorded was taken back. */
export interface Reversal {
  reason: string;
  reversed_by: PersonRef;
  reversed_at: Instant;
}

export interface ClaimAdjustment {
  id: Uuid;
  kind: AdjustmentKind;
  amount: Money;
  reason: string;
  recorded_by: PersonRef;
  recorded_at: Instant;
  reversal: Reversal | null;
}

/** Money of a claim given back to its payer; the adjustment says who owes it now. */
export interface PayerRefund {
  id: Uuid;
  /** `PRFND-000001`. */
  number: string;
  amount: Money;
  method: PaymentMethod;
  reference: string;
  adjustment_id: Uuid;
  refunded_by: PersonRef;
  refunded_at: Instant;
  reversal: Reversal | null;
}

/** `GET /claims/{id}` (backend `ClaimPublic`). */
export interface Claim extends InvoiceClaim {
  /** One person set the policy and made the claim: worth a second look. */
  policy_set_by_claimer: boolean;
  patient: PatientSummary;
  invoice: { id: Uuid; number: string; total: Money; balance: Money; issued_at: Instant };
}

/** One transfer or cheque from a payer (backend `PayerPaymentSummary`). */
export interface PayerPaymentSummary {
  id: Uuid;
  /** `PRCPT-000001`. */
  number: string;
  payer: PayerSummary;
  amount: Money;
  method: PaymentMethod;
  reference: string;
  received_by: PersonRef;
  received_at: Instant;
  reversal: Reversal | null;
}

export interface PayerPayment extends PayerPaymentSummary {
  claims: { claim_id: Uuid; claim_number: string; amount: Money }[];
}

/** Why, when and by whom an invoice was voided (backend `InvoiceVoidPublic`). */
export interface InvoiceVoid {
  reason: string;
  voided_by: PersonRef;
  voided_at: Instant;
}

/** What a receipt says the invoice stood at before it (returns, claims, credit notes). */
interface ReceiptInvoiceFigures {
  invoice_number: string;
  invoice_total: Money;
  invoice_returned: Money;
  invoice_covered: Money;
  invoice_credited: Money;
}

export interface PaymentReceipt extends ReceiptInvoiceFigures {
  balance_after: Money;
  currency: string;
  payment: Payment;
}

export interface RefundReceipt extends ReceiptInvoiceFigures {
  balance_after: Money;
  currency: string;
  payment_receipt_number: string;
  refund: Refund;
}

export interface PatientBalance {
  patient: PatientSummary;
  currency: string;
  /** Owed across all invoices that aren't void. */
  outstanding: Money;
  /** Invoices with something still owed. */
  open_invoices: OpenInvoice[];
}

export interface OpenInvoice {
  id: Uuid;
  number: string;
  total: Money;
  returned: Money;
  covered: Money;
  credited: Money;
  balance: Money;
  issued_at: Instant;
}

/** What `POST /invoices/{id}/credit-notes` returns (backend `CreditNoteReceipt`). */
export interface CreditNoteReceipt extends ReceiptInvoiceFigures {
  balance_after: Money;
  currency: string;
  credit_note: CreditNote;
}

/** A credit note in `GET /credit-notes` (backend `CreditNoteListed`). */
export interface CreditNoteListed extends CreditNote {
  invoice_number: string;
  patient: PatientSummary;
}

/* ---------- Cash shifts (guide 3.9) ---------- */

/** One cashier's drawer, from the float counted at the start to the count at the end. */
export interface CashShift {
  id: Uuid;
  /** `SHIFT-000001`. */
  number: string;
  cashier: PersonRef;
  opening_float: Money;
  opened_at: Instant;
  is_open: boolean;
  cash_in: Money;
  cash_out: Money;
  /** What the drawer should hold: opening float + cash in - cash out. */
  expected: Money;
  counted: Money | null;
  /** counted - expected; negative when short. */
  difference: Money | null;
  reason: string | null;
  closed_by: PersonRef | null;
  closed_at: Instant | null;
}

/** One cash payment or cash refund of a shift. */
export interface ShiftCashLine {
  number: string;
  invoice_number: string;
  amount: Money;
  at: Instant;
}

export interface ShiftDepositLine {
  number: string;
  admission_number: string;
  amount: Money;
  at: Instant;
}

export interface ShiftPayoutLine {
  number: string;
  doctor_name: string;
  amount: Money;
  at: Instant;
}

export interface ShiftSupplierLine {
  number: string;
  supplier_name: string;
  amount: Money;
  at: Instant;
}

/** `GET /cash-shifts/{id}`: the shift with every cash movement, for a close-out sheet. */
export interface CashShiftDetail extends CashShift {
  payments: ShiftCashLine[];
  refunds: ShiftCashLine[];
  deposits: ShiftDepositLine[];
  deposit_refunds: ShiftDepositLine[];
  doctor_payouts: ShiftPayoutLine[];
  supplier_payments: ShiftSupplierLine[];
  supplier_reversals: ShiftSupplierLine[];
}

/* ---------- Insurers, companies and patients' policies (guide 3.9) ---------- */

export type PayerKind = "insurance" | "corporate";

export interface PayerSummary {
  id: Uuid;
  name: string;
  kind: PayerKind;
}

/** An insurer, or an employer that pays its people's bills. Deactivated, never deleted. */
export interface Payer extends PayerSummary {
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  is_active: boolean;
  created_at: Instant;
  updated_at: Instant;
}

/** Which payer covers a patient, and how much of each bill (backend `PolicyPublic`). */
export interface Policy {
  id: Uuid;
  patient_id: Uuid;
  payer: PayerSummary;
  member_number: string;
  /** "80.00". */
  cover_percent: string;
  valid_from: Day | null;
  valid_until: Day | null;
  is_active: boolean;
  /** Who recorded or last changed it: they can't settle claims made on it. */
  set_by: PersonRef | null;
  created_at: Instant;
  updated_at: Instant;
}

/* ---------- Doctors' fee shares and payouts (guide 3.9) ---------- */

export interface EarningsDoctor {
  id: Uuid;
  employee_number: string;
  full_name: string;
}

/** One paid invoice line whose share the hospital owes the doctor. */
export interface EarningsLine {
  invoice_item_id: Uuid;
  invoice_number: string;
  issued_at: Instant;
  patient_number: string;
  description: string;
  amount: Money;
  share: Money;
}

export interface DoctorEarnings {
  doctor: EarningsDoctor;
  /** Oldest first. */
  lines: EarningsLine[];
  /** What a payout now would pay. */
  total: Money;
  /** Shares on invoices that still owe something: not payable yet. */
  awaiting_payment: Money;
}

/** A payout in `GET /doctors/{id}/payouts` (backend `DoctorPayoutSummary`). */
export interface DoctorPayoutSummary {
  id: Uuid;
  /** `PAYOUT-000001`. */
  number: string;
  amount: Money;
  method: PaymentMethod;
  reference: string | null;
  paid_by: PersonRef;
  paid_at: Instant;
}

export interface DoctorPayout extends DoctorPayoutSummary {
  doctor: EarningsDoctor;
  note: string | null;
  cash_shift_id: Uuid | null;
  lines: { invoice_item_id: Uuid; invoice_number: string; description: string; share: Money }[];
}

/* ---------- Dues (guide 3.11) ---------- */

interface DuesAges {
  outstanding: Money;
  /** 0 to 30 days. */
  current: Money;
  days_31_60: Money;
  days_61_90: Money;
  over_90: Money;
}

export interface PatientDuesRow extends DuesAges {
  patient_id: Uuid;
  patient_number: string;
  full_name: string;
  phone: string | null;
  oldest_invoice_date: string;
  days_outstanding: number;
  open_invoices: number;
}

/** Everything patients owe as of `as_of` (no period). */
export interface DuesReport {
  as_of: string;
  timezone: string;
  currency: string;
  rows: PatientDuesRow[];
  totals: DuesAges & { open_invoices: number; patients: number };
}

/* ---------- Pharmacy ---------- */

export type MedicineForm =
  | "tablet"
  | "capsule"
  | "syrup"
  | "suspension"
  | "injection"
  | "infusion"
  | "cream"
  | "ointment"
  | "drops"
  | "inhaler"
  | "suppository"
  | "powder"
  | "other";

export interface MedicineRef {
  id: Uuid;
  name: string;
  generic_name?: string | null;
  form?: MedicineForm;
  strength?: string | null;
}

export interface Medicine {
  id: Uuid;
  name: string;
  generic_name: string | null;
  form: MedicineForm;
  strength: string;
  drug_class: string | null;
  unit_price: Money | null;
  reorder_level: number;
  /** May be sold over the counter, without a prescription. */
  otc: boolean;
  is_active: boolean;
  created_at: Instant;
}

export interface StockRow {
  medicine: MedicineRef;
  usable: number;
  expired: number;
  next_expiry: Day | null;
  reorder_level: number;
  low: boolean;
}

export interface Batch {
  id: Uuid;
  medicine: MedicineRef;
  batch_number: string;
  expiry_date: Day;
  quantity_received: number;
  quantity_on_hand: number;
  unit_cost: Money | null;
  supplier: string | null;
  received_at: Instant;
  /** Earlier expiry dates put right, oldest first (usually none). */
  expiry_corrections: ExpiryCorrection[];
}

export interface ExpiryCorrection {
  from_date: Day;
  to_date: Day;
  reason: string;
  corrected_by: PersonRef;
  corrected_at: Instant;
}

/** `GET /pharmacy/expiring` (backend `ExpiringBatch`), soonest first. */
export interface ExpiringBatch {
  batch: Batch;
  expired: boolean;
  /** Negative once expired. */
  days_left: number;
}

export type MovementKind =
  | "received"
  | "dispensed"
  | "returned"
  | "adjustment"
  | "write_off"
  | "supplier_return";

export interface StockMovement {
  id: Uuid;
  batch_id: Uuid;
  kind: MovementKind;
  quantity: number;
  balance_after: number;
  reason: string | null;
  reference?: string | null;
  recorded_by: PersonRef | null;
  recorded_at: Instant;
}

/** One prescription line at the counter (backend `DispensingLineStatus`). */
export interface DispensingLineStatus {
  prescription_item_id: Uuid;
  /** Order on the prescription, from 0. */
  position: number;
  medicine: MedicineRef;
  prescribed: number;
  dispensed: number;
  remaining: number;
}

/** What one handover took from one batch (backend `DispensedFromBatch`). No batch id. */
export interface DispensedFromBatch {
  /** Names this line when returning medicines. */
  id: Uuid;
  /** Null for ward supplies and over-the-counter sales. */
  prescription_item_id: Uuid | null;
  /** The stay's medicine order, for a ward supply. */
  medication_order_id: Uuid | null;
  medicine: MedicineRef;
  batch_number: string;
  expiry_date: Day;
  quantity: number;
  /** Units of this line the patient has given back. */
  returned: number;
}

/** The invoice raised for a handover. It carries no currency: use `config.currency`. */
export interface InvoiceReference {
  id: Uuid;
  number: string;
  total: Money;
}

/** `GET /prescriptions/{id}/dispensing` (backend `DispensingStatus`). */
export interface DispensingStatus {
  prescription_id: Uuid;
  prescription_status: PrescriptionStatus;
  lines: DispensingLineStatus[];
  dispensations: Dispensation[];
}

/** One handover (backend `DispensationPublic`), also the 201 of `POST .../dispense`. */
export interface Dispensation {
  id: Uuid;
  /** Null for ward supplies and over-the-counter sales. */
  prescription_id: Uuid | null;
  /** The stay, for a ward supply. */
  admission_id: Uuid | null;
  patient_id: Uuid;
  /** Raised for exactly what was handed over. */
  invoice: InvoiceReference;
  items: DispensedFromBatch[];
  /** Medicines given back, oldest first. */
  returns: MedicineReturn[];
  dispensed_by: PersonRef;
  dispensed_at: Instant;
  /** Why an over-the-counter sale went ahead despite safety warnings. */
  override_reason: string | null;
  overridden_warnings: SafetyWarning[] | null;
}

export interface ReturnedLine {
  dispensation_item_id: Uuid;
  medicine: MedicineRef;
  batch_number: string;
  quantity: number;
  resellable: boolean;
  /** As billed on the invoice. */
  unit_price: Money;
  amount: Money;
}

/** Backend `MedicineReturnPublic` (`RT-000001`). */
export interface MedicineReturn {
  id: Uuid;
  number: string;
  dispensation_id: Uuid;
  invoice: InvoiceReference;
  /** Still owed right after; null when listed under a dispensation. */
  invoice_balance: Money | null;
  items: ReturnedLine[];
  amount: Money;
  reason: string;
  /** Null when listed under a dispensation. */
  refunds: Refund[] | null;
  returned_by: PersonRef;
  returned_at: Instant;
}

/* ---------- Purchasing (guide 3.10) ---------- */

export interface Supplier {
  id: Uuid;
  name: string;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  is_active: boolean;
  created_at: Instant;
  updated_at: Instant;
}

export interface SupplierSummary {
  id: Uuid;
  name: string;
}

export type PurchaseOrderStatus = "draft" | "submitted" | "approved" | "closed" | "cancelled";

/** One arrival against an order line (backend `DeliveredBatch`). */
export interface DeliveredBatch {
  delivery_number: string;
  challan_number: string;
  batch_id: Uuid;
  batch_number: string;
  expiry_date: Day;
  quantity: number;
  /** What this arrival cost per unit. */
  unit_cost: Money | null;
  received_at: Instant;
}

export interface PurchaseOrderLine {
  id: Uuid;
  medicine: MedicineRef;
  quantity: number;
  /** The agreed cost per unit. */
  unit_cost: Money | null;
  received: number;
  /** Units still expected (0 once closed or complete). */
  outstanding: number;
  deliveries: DeliveredBatch[];
}

export interface DeliveryLine {
  /** Names this arrival when returning stock to the supplier. */
  id: Uuid;
  order_line_id: Uuid;
  medicine: MedicineRef;
  batch_id: Uuid;
  batch_number: string;
  expiry_date: Day;
  quantity: number;
  unit_cost: Money | null;
}

export interface Delivery {
  id: Uuid;
  /** `DL-000001`. */
  number: string;
  /** The supplier's delivery or invoice number. */
  challan_number: string;
  note: string | null;
  received_by: PersonRef;
  received_at: Instant;
  lines: DeliveryLine[];
}

/** A row of `GET /purchase-orders` (backend `PurchaseOrderSummaryPublic`), newest first. */
export interface PurchaseOrderSummary {
  id: Uuid;
  /** `PO-000001`. */
  number: string;
  supplier: SupplierSummary;
  status: PurchaseOrderStatus;
  /** Approved, and everything has arrived. */
  fully_received: boolean;
  created_by: PersonRef;
  created_at: Instant;
  submitted_at: Instant | null;
  approved_at: Instant | null;
  closed_at: Instant | null;
  /** Quantities at the agreed costs; null while any line's cost is unknown. */
  ordered_value: Money | null;
}

export interface PurchaseOrder extends PurchaseOrderSummary {
  note: string | null;
  /** Why it was sent back to draft, until it is submitted again. */
  rejection_reason: string | null;
  approved_by: PersonRef | null;
  closed_by: PersonRef | null;
  close_reason: string | null;
  /** What has arrived, at each arrival's cost; null while any cost is unknown. */
  received_value: Money | null;
  lines: PurchaseOrderLine[];
  deliveries: Delivery[];
}

/* ---------- Follow-ups, referrals, certificates, letters (guide 3.3, 3.6) ---------- */

type Cancelled = { reason: string; cancelled_by: PersonRef; cancelled_at: Instant } | null;

export type FollowUpState = "due" | "booked" | "attended" | "missed";

/** `GET /follow-ups`: who the doctors asked back. Never the instructions. */
export interface FollowUp {
  consultation_id: Uuid;
  patient: PatientSummary;
  doctor: DoctorRef;
  visit_date: Day;
  follow_up_date: Day;
  state: FollowUpState;
  /** The upcoming visit (booked) or the completed one (attended). */
  appointment: Appointment | null;
}

export type ReferralUrgency = "routine" | "urgent";
export type ReferralState = "pending" | "booked" | "seen" | "cancelled";

interface ReferralBase {
  id: Uuid;
  consultation_id: Uuid;
  patient: PatientSummary;
  from_doctor: DoctorRef;
  to_department: DepartmentRef;
  /** Null: any doctor in the department. */
  to_doctor: DoctorRef | null;
  urgency: ReferralUrgency;
  referred_at: Instant;
}

/** On the worklist (`appointments:read`): never the reason. */
export interface ReferralListed extends ReferralBase {
  state: ReferralState;
  appointment: Appointment | null;
}

/** The referral in full (`consultations:read`, audited). */
export interface Referral extends ReferralBase {
  reason: string;
  referred_by: PersonRef;
  cancellation: Cancelled;
}

export type CertificateKind = "sick_leave" | "fitness" | "attendance";

interface IssuedDocument {
  id: Uuid;
  number: string;
  consultation_id: Uuid;
  patient: PatientSummary;
  doctor: DoctorRef;
  /** Copied in when issued (a certificate's only if `show_diagnosis` was set). */
  diagnosis: string | null;
  issued_by: PersonRef;
  issued_at: Instant;
  cancellation: Cancelled;
}

/** A medical certificate (`CERT-000001`). Never changes: cancel and issue a new one. */
export interface Certificate extends IssuedDocument {
  kind: CertificateKind;
  unfit_from: Day | null;
  unfit_until: Day | null;
  fit_from: Day | null;
  remarks: string | null;
}

/** A referral letter to someone outside (`REF-000001`). */
export interface ReferralLetter extends IssuedDocument {
  referred_to: string;
  urgency: ReferralUrgency;
  reason: string;
  clinical_summary: string | null;
}

/* ---------- Prescription templates (guide 3.8) ---------- */

export interface PrescriptionTemplateItem {
  position: number;
  medicine: MedicineRef;
  /** False: the medicine was deactivated; drop or replace it before issuing. */
  medicine_active: boolean;
  dose: string;
  route: Route;
  frequency: string;
  duration_days: number | null;
  quantity: number;
  instructions: string | null;
}

/** One of the signed-in user's own templates. */
export interface PrescriptionTemplate {
  id: Uuid;
  name: string;
  notes: string | null;
  /** False when any item's medicine is no longer in use. */
  usable: boolean;
  items: PrescriptionTemplateItem[];
  created_at: Instant;
  updated_at: Instant;
}

/* ---------- Waiting-room screen (guide 3.4) ---------- */

/** No names and no urgency, on purpose; `waiting_numbers` are not the calling order. */
export interface DisplayBoard {
  doctor: { id: Uuid; full_name: string };
  now_seeing: number | null;
  waiting_numbers: number[];
  waiting: number;
}

export interface QueueDisplay {
  date: Day;
  updated_at: Instant;
  doctors: DisplayBoard[];
}

/* ---------- Patient chart extras (guide 3.2) ---------- */

/** Backend `StaffSummary`: a staff member named on a record. */
export interface StaffSummary {
  id: Uuid;
  employee_number: string;
  full_name: string;
}

export interface Withdrawal {
  reason: string;
  withdrawn_by: PersonRef;
  withdrawn_at: Instant;
}

/** Vital signs in fixed units; only the measurements taken are set. */
export interface VitalMeasurements {
  systolic_mmhg?: number | null;
  diastolic_mmhg?: number | null;
  pulse_bpm?: number | null;
  respiratory_rate?: number | null;
  temperature_c?: number | null;
  spo2_percent?: number | null;
  weight_kg?: number | null;
  height_cm?: number | null;
  blood_glucose_mmol_l?: number | null;
  pain_score?: number | null;
}

export interface VitalSigns extends VitalMeasurements {
  id: Uuid;
  patient_id: Uuid;
  appointment_id: Uuid | null;
  measured_at: Instant;
  /** kg/m², one decimal, when weight and height were both taken. */
  bmi: number | null;
  entered_in_error: boolean;
  withdrawal: Withdrawal | null;
  recorded_by: PersonRef;
  recorded_at: Instant;
}

export type SmsKind =
  | "appointment_reminder"
  | "follow_up_reminder"
  | "lab_report_ready"
  | "imaging_report_ready"
  | "appointment_moved";
export type SmsStatus = "pending" | "sent" | "failed";

export interface SmsMessage {
  id: Uuid;
  kind: SmsKind;
  phone: string;
  text: string;
  status: SmsStatus;
  error: string | null;
  attempts: number;
  /** A failed text with this is tried again then; without it, it failed for good. */
  retry_at: Instant | null;
  created_at: Instant;
  sent_at: Instant | null;
}

export interface PatientMergeResult {
  patient: Patient;
  /** Rows moved, per table. */
  moved: Record<string, number>;
}

/* Vaccinations */

export interface VaccineRef {
  id: Uuid;
  name: string;
}

export interface Vaccine extends VaccineRef {
  description: string | null;
  is_active: boolean;
}

export type AgeStep = "days" | "weeks" | "months" | "years";

export interface VaccinationScheduleDose {
  vaccine: VaccineRef;
  dose_number: number;
  due_age: number;
  due_age_unit: AgeStep;
  min_days_after_previous: number | null;
}

export interface VaccinationSchedule {
  id: Uuid;
  name: string;
  description: string | null;
  /** Only patients of this sex; null for everyone. */
  sex: Sex | null;
  until_age: number | null;
  until_age_unit: AgeStep | null;
  is_active: boolean;
  doses: VaccinationScheduleDose[];
}

export type VaccinationSite = "left_arm" | "right_arm" | "left_thigh" | "right_thigh" | "oral" | "other";

export interface Immunization {
  id: Uuid;
  patient_id: Uuid;
  vaccine: VaccineRef;
  dose_number: number;
  given_on: Day;
  /** False for a dose copied from the patient's card. */
  given_here: boolean;
  batch_number: string | null;
  site: VaccinationSite | null;
  appointment_id: Uuid | null;
  notes: string | null;
  entered_in_error: boolean;
  withdrawal: Withdrawal | null;
  recorded_by: PersonRef;
  recorded_at: Instant;
}

/** `overdue` is 4 weeks or more late; `no_birth_date` has no `due_on`. */
export type DoseStatus = "given" | "overdue" | "due" | "upcoming" | "no_birth_date";

export interface ForecastDose {
  vaccine: VaccineRef;
  dose_number: number;
  due_on: Day | null;
  status: DoseStatus;
  given: Immunization | null;
}

export interface ScheduleForecast {
  schedule: { id: Uuid; name: string };
  doses: ForecastDose[];
}

export interface ImmunizationChart {
  /** Latest given first. */
  records: Immunization[];
  schedules: ScheduleForecast[];
  birth_date_estimated: boolean;
}

/** The overview's `vaccinations_due`: doses due or overdue. */
export interface DueDose {
  schedule: { id: Uuid; name: string };
  vaccine: VaccineRef;
  dose_number: number;
  due_on: Day;
  status: DoseStatus;
}

/* Consents */

export type ConsentKind = "admission" | "surgery" | "anaesthesia" | "blood_transfusion" | "procedure" | "other";
export type ConsentDecision = "granted" | "refused";
export type ConsentSigner = "patient" | "representative";
export type ConsentStatus = "granted" | "refused" | "withdrawn" | "entered_in_error";

export interface Consent {
  id: Uuid;
  patient_id: Uuid;
  kind: ConsentKind;
  procedure: string;
  risks_explained: string | null;
  decision: ConsentDecision;
  status: ConsentStatus;
  signed_by: ConsentSigner;
  representative_name: string | null;
  representative_relationship: string | null;
  witness_name: string | null;
  explained_by: StaffSummary | null;
  signed_at: Instant;
  admission_id: Uuid | null;
  appointment_id: Uuid | null;
  withdrawal: (Withdrawal & { entered_in_error: boolean }) | null;
  recorded_by: PersonRef;
  recorded_at: Instant;
}

/* Births and deaths */

export interface RecordCancellation {
  reason: string;
  cancelled_by: PersonRef;
  cancelled_at: Instant;
}

export type BirthOutcome = "live_birth" | "stillbirth";
export type DeliveryMethod = "vaginal" | "assisted" | "caesarean";

/** Recorded on the mother's chart (`BIRTH-000001`). */
export interface BirthRecord {
  id: Uuid;
  number: string;
  patient_id: Uuid;
  born_at: Instant;
  outcome: BirthOutcome;
  sex: Sex;
  weight_grams: number;
  delivery_method: DeliveryMethod;
  gestation_weeks: number | null;
  birth_order: number;
  baby_name: string | null;
  father_name: string | null;
  attended_by: StaffSummary | null;
  admission_id: Uuid | null;
  notes: string | null;
  cancellation: RecordCancellation | null;
  recorded_by: PersonRef;
  recorded_at: Instant;
}

export type DeathPlace = "inpatient" | "emergency" | "outpatient" | "dead_on_arrival";
export type DeathManner = "natural" | "accident" | "suicide" | "homicide" | "pending_investigation" | "undetermined";

export interface DeathRecord {
  id: Uuid;
  number: string;
  patient_id: Uuid;
  died_at: Instant;
  place: DeathPlace;
  admission_id: Uuid | null;
  immediate_cause: string;
  due_to_1: string | null;
  due_to_2: string | null;
  due_to_3: string | null;
  other_conditions: string | null;
  manner: DeathManner;
  certified_by: StaffSummary;
  cancellation: RecordCancellation | null;
  recorded_by: PersonRef;
  recorded_at: Instant;
}

/* Attachments */

export type AttachmentKind =
  | "outside_report"
  | "imaging"
  | "discharge_summary"
  | "referral_note"
  | "identity"
  | "consent_form"
  | "other";

export interface Attachment {
  id: Uuid;
  patient_id: Uuid;
  kind: AttachmentKind;
  title: string;
  document_date: Day | null;
  filename: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  uploaded_by: PersonRef;
  uploaded_at: Instant;
  withdrawal: Withdrawal | null;
}

/* Overview */

export type OverviewSection =
  | "medical_history"
  | "vital_signs"
  | "lab_results"
  | "imaging_reports"
  | "prescriptions"
  | "balance"
  | "immunizations"
  | "consents"
  | "vital_records"
  | "inpatient_care";

export type ResultFlag = "low" | "normal" | "high";

export interface LabValue {
  name: string;
  unit: string | null;
  value: string;
  value_numeric: number | null;
  reference_low: number | null;
  reference_high: number | null;
  reference_text: string | null;
  flag: ResultFlag | null;
}

/** The overview's lab results: verified ones for clinicians, the latest entered for the lab. */
export interface RecentLabResult {
  id: Uuid;
  lab_test: { id: Uuid; code: string; name: string };
  status: "ordered" | "collected" | "entered" | "verified" | "cancelled";
  collected_at: Instant | null;
  result: {
    version: number;
    values: LabValue[];
    comment: string | null;
    recorded_at: Instant;
    verification: { verified_by: PersonRef; verified_at: Instant } | null;
  } | null;
  order: { id: Uuid; number: string; priority: "routine" | "urgent"; ordered_at: Instant };
}

/** The overview's imaging reports: signed ones for clinicians, the latest for imaging staff. */
export interface RecentImagingReport {
  id: Uuid;
  exam: { id: Uuid; code: string; name: string };
  exam_name: string;
  side: "left" | "right" | null;
  status: "ordered" | "performed" | "reported" | "signed" | "cancelled";
  performed_at: Instant | null;
  report: {
    version: number;
    findings: string;
    impression: string;
    urgent_finding: boolean;
    recorded_at: Instant;
    signature: { doctor: StaffSummary; signed_at: Instant } | null;
  } | null;
  order: { id: Uuid; number: string; priority: "routine" | "urgent"; ordered_at: Instant };
}

/**
 * `GET /patients/{id}/overview`, the chart's first screen. A section the reader may not
 * see is null and missing from `included`: hide its panel; an included empty list is
 * "None recorded".
 */
export interface PatientOverview {
  patient: Patient;
  included: OverviewSection[];
  allergies: HistoryEntry[] | null;
  chronic_conditions: HistoryEntry[] | null;
  current_medications: HistoryEntry[] | null;
  latest_vital_signs: VitalSigns | null;
  recent_lab_results: RecentLabResult[] | null;
  recent_imaging_reports: RecentImagingReport[] | null;
  running_prescriptions: Prescription[] | null;
  vaccinations_due: DueDose[] | null;
  consents_on_file: Consent[] | null;
  death: { id: Uuid; number: string; died_at: Instant } | null;
  /** Running on the current stay; empty when not admitted. */
  ward_medicines: MedicationOrder[] | null;
  outstanding: Money | null;
  currency: string;
}

/* ---------- Laboratory (guide 3.0, 3.17) ---------- */

export type SampleType = "blood" | "urine" | "stool" | "sputum" | "swab" | "body_fluid" | "other";
export type ParameterKind = "numeric" | "text";
export type LabAgeUnit = "days" | "months" | "years";
export type LabPriority = "routine" | "urgent";
export type LabItemStatus = "ordered" | "collected" | "entered" | "verified" | "cancelled";

/** A reference range by sex and/or age; the first that fits the patient applies. */
export interface LabRange {
  sex: "male" | "female" | null;
  age_unit: LabAgeUnit;
  /** Inclusive. */
  age_from: number;
  /** Exclusive; null for no upper limit. */
  age_to: number | null;
  reference_low: number | null;
  reference_high: number | null;
  reference_text: string | null;
}

export interface LabParameter {
  id: Uuid;
  position: number;
  name: string;
  unit: string | null;
  kind: ParameterKind;
  reference_low: number | null;
  reference_high: number | null;
  reference_text: string | null;
  ranges: LabRange[];
}

export interface LabTestSummary {
  id: Uuid;
  code: string;
  name: string;
  sample_type: SampleType;
}

/** The price-list entry a lab test or imaging exam is billed at. */
export interface CatalogueServicePrice {
  id: Uuid;
  code: string;
  price: Money;
  is_active: boolean;
}

export interface LabTest extends LabTestSummary {
  service: CatalogueServicePrice;
  parameters: LabParameter[];
  is_active: boolean;
  created_at: Instant;
}

/** A parameter as `POST /lab-tests` and `PATCH` take it (limits as decimal strings). */
export interface LabParameterInput {
  name: string;
  unit?: string | null;
  kind: ParameterKind;
  reference_low?: string | null;
  reference_high?: string | null;
  reference_text?: string | null;
  ranges?: {
    sex?: "male" | "female" | null;
    age_unit: LabAgeUnit;
    age_from: number;
    age_to?: number | null;
    reference_low?: string | null;
    reference_high?: string | null;
    reference_text?: string | null;
  }[];
}

export interface LabResultVersion {
  version: number;
  values: LabValue[];
  comment: string | null;
  change_reason: string | null;
  recorded_by: PersonRef;
  recorded_at: Instant;
  verification: { verified_by: PersonRef; verified_at: Instant } | null;
  /** The ordering doctor's note that they saw this abnormal result. */
  acknowledgement: { acknowledged_by: PersonRef; acknowledged_at: Instant } | null;
}

export interface LabSampleRejection {
  /** Null for someone who only bills the order. */
  reason: string | null;
  collected_at: Instant;
  collected_by: PersonRef;
  rejected_by: PersonRef;
  rejected_at: Instant;
}

export interface LabOrderItem {
  id: Uuid;
  position: number;
  lab_test: LabTestSummary;
  status: LabItemStatus;
  collected_at: Instant | null;
  collected_by: PersonRef | null;
  cancelled_at: Instant | null;
  cancelled_by: PersonRef | null;
  cancel_reason: string | null;
  /** Oldest first; each sent the test back to `ordered`. */
  rejections: LabSampleRejection[];
  /** Clinicians: the latest verified version; the lab: the latest; others and worklists: null. */
  result: LabResultVersion | null;
}

/** The order's bill (lab and imaging orders). */
export interface OrderInvoice {
  id: Uuid;
  number: string;
  status: InvoiceStatus;
}

export interface LabOrder {
  id: Uuid;
  /** LAB-000001: written on the sample tubes. */
  number: string;
  patient: PatientSummary;
  consultation_id: Uuid | null;
  admission_id: Uuid | null;
  /** From the consultation or the stay; null for outside referrals. */
  ordering_doctor: StaffSummary | null;
  referred_by: string | null;
  clinical_info: string | null;
  priority: LabPriority;
  ordered_by: PersonRef;
  ordered_at: Instant;
  invoice: OrderInvoice | null;
  items: LabOrderItem[];
}

/** `GET /lab-results/abnormal`: a verified test result with a value out of range. */
export interface AbnormalResult {
  lab_order_id: Uuid;
  lab_order_number: string;
  priority: LabPriority;
  item_id: Uuid;
  patient: PatientSummary;
  lab_test: LabTestSummary;
  version: number;
  verified_by: PersonRef;
  verified_at: Instant;
  /** Only the flagged values. */
  abnormal_values: LabValue[];
  acknowledgement: { acknowledged_by: PersonRef; acknowledged_at: Instant } | null;
}

/* ---------- Imaging (guide 3.16) ---------- */

export type ImagingModality = "xray" | "ultrasound" | "ct" | "mri" | "mammography" | "fluoroscopy" | "other";
export type ImagingItemStatus = "ordered" | "performed" | "reported" | "signed" | "cancelled";
export type BodySide = "left" | "right";
export type ImagingPriority = "routine" | "urgent";

export interface ImagingExamSummary {
  id: Uuid;
  code: string;
  name: string;
  modality: ImagingModality;
}

export interface ImagingExam extends ImagingExamSummary {
  /** A paired part (knee, hand): ordering it needs a side. */
  sided: boolean;
  uses_radiation: boolean;
  /** What to tell the patient, e.g. "Fast for 6 hours". */
  preparation: string | null;
  service: CatalogueServicePrice;
  is_active: boolean;
  created_at: Instant;
}

export interface ImagingSignature {
  doctor: StaffSummary;
  signed_by: PersonRef;
  signed_at: Instant;
}

export interface ImagingReportVersion {
  version: number;
  findings: string;
  impression: string;
  urgent_finding: boolean;
  change_reason: string | null;
  recorded_by: PersonRef;
  recorded_at: Instant;
  signature: ImagingSignature | null;
  acknowledgement: { acknowledged_by: PersonRef; acknowledged_at: Instant } | null;
}

export interface ImagingOrderItem {
  id: Uuid;
  position: number;
  /** As it is in the catalogue now. */
  exam: ImagingExamSummary;
  /** What it was called when ordered: show this one. */
  exam_name: string;
  side: BodySide | null;
  status: ImagingItemStatus;
  performed_at: Instant | null;
  performed_by: PersonRef | null;
  pregnancy_checked: boolean;
  cancelled_at: Instant | null;
  cancelled_by: PersonRef | null;
  cancel_reason: string | null;
  /** Clinicians: the latest signed version; imaging staff: the latest; others and worklists: null. */
  report: ImagingReportVersion | null;
}

export interface ImagingOrder {
  id: Uuid;
  /** IMG-000001: written on the films. */
  number: string;
  patient: PatientSummary;
  consultation_id: Uuid | null;
  admission_id: Uuid | null;
  ordering_doctor: StaffSummary | null;
  referred_by: string | null;
  clinical_info: string | null;
  priority: ImagingPriority;
  ordered_by: PersonRef;
  ordered_at: Instant;
  invoice: OrderInvoice | null;
  items: ImagingOrderItem[];
}

/** `GET /imaging-reports/urgent`: a signed report with an urgent finding. */
export interface UrgentFinding {
  imaging_order_id: Uuid;
  imaging_order_number: string;
  item_id: Uuid;
  patient: PatientSummary;
  exam: ImagingExamSummary;
  exam_name: string;
  side: BodySide | null;
  version: number;
  impression: string;
  signature: ImagingSignature;
  acknowledgement: { acknowledged_by: PersonRef; acknowledged_at: Instant } | null;
}

/* ---------- Inpatient care (guide 3.15) ---------- */

/** What a bed costs per day: a `bed` service on the price list. */
export interface DailyCharge {
  id: Uuid;
  code: string;
  name: string;
  price: Money;
}

export interface Bed {
  id: Uuid;
  ward_id: Uuid;
  label: string;
  daily_charge: DailyCharge;
  is_active: boolean;
}

export interface Ward {
  id: Uuid;
  name: string;
  is_active: boolean;
  /** Every bed, out-of-use ones included. */
  beds: Bed[];
  created_at: Instant;
  updated_at: Instant;
}

export interface BoardBed {
  id: Uuid;
  label: string;
  daily_charge: DailyCharge;
  occupant: { admission_id: Uuid; admission_number: string; patient: PatientSummary; since: Instant } | null;
}

export interface BoardWard {
  id: Uuid;
  name: string;
  free: number;
  occupied: number;
  beds: BoardBed[];
}

/** `GET /wards/board`: every bed in use, ward by ward. */
export interface BedBoard {
  free: number;
  occupied: number;
  wards: BoardWard[];
}

export type AdmissionStatus = "admitted" | "discharged" | "cancelled";
export type DischargeOutcome = "recovered" | "referred" | "left_against_advice" | "died";

export interface BedRef {
  id: Uuid;
  label: string;
  ward: { id: Uuid; name: string };
}

export interface BedStay {
  bed: BedRef;
  started_at: Instant;
  ended_at: Instant | null;
  started_by: PersonRef;
}

/** A patient's stay (`ADM-000001`), from admission to discharge. */
export interface Admission {
  id: Uuid;
  number: string;
  status: AdmissionStatus;
  patient: PatientSummary;
  doctor: StaffSummary;
  /** Where the patient is now; null once the stay has ended. */
  bed: BedRef | null;
  admitted_at: Instant;
  admitted_by: PersonRef;
  discharged_at: Instant | null;
  discharged_by: PersonRef | null;
  outcome: DischargeOutcome | null;
  cancelled_at: Instant | null;
  cancelled_by: PersonRef | null;
  /** Oldest first. */
  stays: BedStay[];
}

/** Money taken in advance for a stay (`DEP-000001`). */
export interface Deposit {
  id: Uuid;
  number: string;
  amount: Money;
  method: PaymentMethod;
  reference: string | null;
  cash_shift_id: Uuid | null;
  received_by: PersonRef;
  received_at: Instant;
}

/** What was left of a deposit, given back after discharge (`DR-000001`). */
export interface DepositRefund {
  id: Uuid;
  number: string;
  amount: Money;
  method: PaymentMethod;
  reason: string;
  cash_shift_id: Uuid | null;
  refunded_by: PersonRef;
  refunded_at: Instant;
}

/** `GET /admissions/{id}/account`: the stay's money as it stands now. */
export interface AdmissionAccount {
  admission: Admission;
  /** Oldest first, void ones included (they count for nothing). */
  invoices: { id: Uuid; number: string; issued_at: Instant; total: Money; balance: Money; is_void: boolean }[];
  deposits: Deposit[];
  deposit_refunds: DepositRefund[];
  billed: Money;
  covered: Money;
  credited: Money;
  /** Still owed on the stay's invoices. */
  due: Money;
  deposited: Money;
  deposit_used: Money;
  deposit_refunded: Money;
  /** The deposit still held. */
  deposit_balance: Money;
  /** The bed days so far at today's charges; null once the stay has ended. */
  bed_charges_so_far: Money | null;
  /** Deposit held, less what is due and the bed days so far. Negative: ask for a top-up. */
  position: Money;
}

/** `round` by a doctor, `nursing` by a nurse. Never edited: corrected by a new note. */
export type WardNoteKind = "round" | "nursing";

export interface WardNote {
  id: Uuid;
  kind: WardNoteKind;
  text: string;
  corrects_note_id: Uuid | null;
  /** A later note corrects this one: strike it through. */
  corrected: boolean;
  author: PersonRef;
  written_at: Instant;
}

export type FluidIntakeKind = "oral" | "intravenous" | "tube_feed" | "other_intake";
export type FluidOutputKind = "urine" | "vomit" | "drain" | "stool" | "other_output";
export type FluidKind = FluidIntakeKind | FluidOutputKind;

export interface FluidEntry {
  id: Uuid;
  kind: FluidKind;
  intake: boolean;
  volume_ml: number;
  measured_at: Instant;
  note: string | null;
  recorded_by: PersonRef;
  recorded_at: Instant;
  withdrawal: Withdrawal | null;
}

/** One hospital day's totals, withdrawn entries left out. */
export interface FluidDay {
  day: Day;
  intake_ml: number;
  output_ml: number;
  balance_ml: number;
}

/** Both oldest first. */
export interface FluidChart {
  days: FluidDay[];
  entries: FluidEntry[];
}

/** What happened with a ward dose; held and refused say why in the note. */
export type WardDoseStatus = "given" | "held" | "refused";

export interface MedicationDose {
  id: Uuid;
  status: WardDoseStatus;
  at: Instant;
  note: string | null;
  recorded_by: PersonRef;
  recorded_at: Instant;
  withdrawal: Withdrawal | null;
}

/** A medicine a doctor ordered for a stay. It runs until stopped or the stay ends. */
export interface MedicationOrder {
  id: Uuid;
  admission_id: Uuid;
  medicine: MedicineRef;
  dose: string;
  route: Route;
  frequency: string;
  as_needed: boolean;
  instructions: string | null;
  doctor: StaffSummary;
  ordered_by: PersonRef;
  ordered_at: Instant;
  override_reason: string | null;
  overridden_warnings: SafetyWarning[] | null;
  stop: { reason: string; stopped_by: PersonRef; stopped_at: Instant } | null;
  /** Not stopped, and the stay is still open. */
  active: boolean;
  /** Units the pharmacy sent for it, less what came back. */
  supplied: number;
  /** Oldest first, withdrawn ones included. */
  doses: MedicationDose[];
}

/** Oldest order first. */
export interface MedicationChart {
  orders: MedicationOrder[];
}

/** A running order as the pharmacy sees it, to supply the ward. */
export interface WardOrder {
  id: Uuid;
  admission_id: Uuid;
  admission_number: string;
  patient: PatientRef;
  medicine: MedicineRef;
  dose: string;
  route: Route;
  frequency: string;
  as_needed: boolean;
  ordered_at: Instant;
  supplied: number;
}

export interface DischargeSummaryContent {
  diagnosis: string;
  hospital_course: string;
  procedures: string | null;
  condition_at_discharge: string | null;
  /** One medicine per line, printed as written. Not a prescription. */
  home_medicines: string | null;
  advice: string | null;
  follow_up_date: Day | null;
}

export interface DischargeSummaryVersion extends DischargeSummaryContent {
  version: number;
  /** Why a signed summary was amended. */
  change_reason: string | null;
  recorded_by: PersonRef;
  recorded_at: Instant;
  signature: { doctor: StaffSummary; signed_by: PersonRef; signed_at: Instant } | null;
}

/** One per stay. Only a signed version prints. */
export interface DischargeSummary {
  id: Uuid;
  admission_id: Uuid;
  /** Oldest first. */
  versions: DischargeSummaryVersion[];
}

/* ---------- Supplier accounts (guide 3.10) ---------- */

/** A delivery a supplier invoice covers; `value` at each arrival's cost, null if any is unknown. */
export interface InvoicedDelivery {
  id: Uuid;
  number: string;
  challan_number: string;
  received_at: Instant;
  value: Money | null;
}

/** A supplier's bill as it arrived (`SINV-000001`). Cancelled with a reason, never changed. */
export interface SupplierInvoice {
  id: Uuid;
  number: string;
  supplier: SupplierSummary;
  /** The supplier's own number: one live invoice per number, ignoring case. */
  invoice_number: string;
  invoice_date: string;
  /** The invoice date when none was given. */
  due_date: string;
  amount: Money;
  note: string | null;
  deliveries: InvoicedDelivery[];
  /** What the named deliveries cost; may differ from `amount` (highlight it). */
  deliveries_value: Money | null;
  recorded_by: PersonRef;
  recorded_at: Instant;
  cancellation: { reason: string; cancelled_by: PersonRef; cancelled_at: Instant } | null;
}

/** An invoice on the account: what is still open (credits go to the oldest due date first). */
export interface AccountInvoice extends SupplierInvoice {
  open_amount: Money;
  days_overdue: number;
}

/** A payment to a supplier (`SPAY-000001`). A wrong one is reversed, never changed. */
export interface SupplierPayment {
  id: Uuid;
  number: string;
  supplier: SupplierSummary;
  amount: Money;
  method: PaymentMethod;
  reference: string | null;
  note: string | null;
  cash_shift_id: Uuid | null;
  paid_by: PersonRef;
  paid_at: Instant;
  reversal: { reason: string; reversed_by: PersonRef; reversed_at: Instant; cash_shift_id: Uuid | null } | null;
}

export type SupplierReturnReason = "expired" | "damaged" | "wrong_item" | "recalled" | "other";

export interface SupplierReturnLine {
  delivery_line_id: Uuid;
  delivery_number: string;
  medicine: MedicineRef;
  batch_id: Uuid;
  batch_number: string;
  expiry_date: string;
  quantity: number;
  unit_credit: Money;
  credit: Money;
}

/** Stock sent back for credit (`SRET-000001`). */
export interface SupplierReturn {
  id: Uuid;
  number: string;
  supplier: SupplierSummary;
  reason: SupplierReturnReason;
  note: string | null;
  returned_by: PersonRef;
  returned_at: Instant;
  lines: SupplierReturnLine[];
  credit: Money;
}

/** `GET /suppliers/{id}/account`: `balance` negative when the supplier owes the hospital. */
export interface SupplierAccount {
  supplier: SupplierSummary;
  as_of: string;
  invoiced: Money;
  paid: Money;
  credited: Money;
  balance: Money;
  overdue: Money;
  invoices: AccountInvoice[];
  payments: SupplierPayment[];
  returns: SupplierReturn[];
}

export interface PayablesFigures {
  balance: Money;
  not_due: Money;
  overdue_1_30: Money;
  overdue_31_60: Money;
  overdue_61_90: Money;
  overdue_over_90: Money;
}

export interface SupplierPayablesRow extends PayablesFigures {
  supplier_id: Uuid;
  name: string;
  phone: string | null;
  open_invoices: number;
  oldest_due_date: string | null;
}

/** `GET /reports/payables`: every supplier with a balance, largest first. Not paged. */
export interface PayablesReport {
  as_of: string;
  timezone: string;
  currency: string;
  rows: SupplierPayablesRow[];
  totals: PayablesFigures & { suppliers: number; open_invoices: number };
}

export interface PayerDuesFigures {
  outstanding: Money;
  /** By the claims' age: 0 to 30 days, then older. */
  current: Money;
  days_31_60: Money;
  days_61_90: Money;
  over_90: Money;
}

export interface PayerDuesRow extends PayerDuesFigures {
  payer_id: Uuid;
  name: string;
  kind: PayerKind;
  oldest_claim_date: Day;
  open_claims: number;
}

/** `GET /reports/payer-dues`: every insurer or company owing money, largest first. Not paged. */
export interface PayerDuesReport {
  as_of: Day;
  timezone: string;
  currency: string;
  rows: PayerDuesRow[];
  totals: PayerDuesFigures & { payers: number; open_claims: number };
}

/* ---------- Reports, dashboard, audit ---------- */

export interface Dashboard {
  today: Day;
  appointments_by_status: Partial<Record<AppointmentStatus, number>>;
  waiting: number;
  in_consultation: number;
  new_patients: number;
  low_stock_medicines: number;
  expiring_batches: number;
  /** Today's revenue figures; null without reports:financial. No currency: use `config.currency`. */
  money: RevenueFigures | null;
}

/**
 * Reports (guide 3.11), field for field from the backend's `app/schemas/report.py`.
 * Each report covers hospital days `date_from` to `date_to`, both included. `rows` is
 * also what `?format=csv` downloads. Amounts may be negative where money went back out.
 */
export interface ReportPeriod {
  date_from: Day;
  date_to: Day;
  timezone: string;
}

export interface RevenueFigures {
  /** Invoices issued and not void. */
  invoices: number;
  /** Their totals, after discounts. */
  invoiced: Money;
  discounts: Money;
  /** Medicine returns recorded in the period. */
  returns: number;
  /** Value of medicines given back; not part of `invoiced`. */
  returned: Money;
  payments: number;
  collected: Money;
  refunds: number;
  refunded: Money;
  /** From patients: collected - refunded; may be negative. */
  net_collected: Money;
  /** Payments from insurers and companies, not reversed. */
  payer_payments: number;
  /** Not part of `collected` or `net_collected`. */
  from_payers: Money;
  payer_refunds: number;
  refunded_to_payers: Money;
  write_offs: number;
  written_off: Money;
  credit_notes: number;
  credited: Money;
}

export interface RevenueDay extends RevenueFigures {
  day: Day;
}

export interface MethodTotals {
  /** A payment method; sorted by method. */
  method: string;
  collected: Money;
  refunded: Money;
  net_collected: Money;
}

export interface CategoryTotal {
  /** A service category, or "medicines" for dispensed medicines; sorted by category. */
  category: string;
  /** Invoice lines, before invoice discounts. */
  billed: Money;
}

export interface RevenueReport {
  period: ReportPeriod;
  currency: string;
  /** Every day of the period. */
  rows: RevenueDay[];
  totals: RevenueFigures;
  by_method: MethodTotals[];
  by_category: CategoryTotal[];
}

export interface AppointmentFigures {
  total: number;
  walk_ins: number;
  completed: number;
  cancelled: number;
  no_show: number;
  /** Still booked, waiting or in consultation. */
  open: number;
}

export interface DoctorAppointments extends AppointmentFigures {
  doctor_id: Uuid;
  employee_number: string;
  doctor_name: string;
}

export interface AppointmentsReport {
  period: ReportPeriod;
  /** Doctors with appointments in the period, by name. */
  rows: DoctorAppointments[];
  totals: AppointmentFigures;
}

export interface PatientFigures {
  /** New patients. */
  registered: number;
  /** Completed appointments. */
  visits: number;
  /** Different patients among those visits; in `totals`, each patient once over the period. */
  patients_seen: number;
}

export interface PatientsDay extends PatientFigures {
  day: Day;
}

export interface CountByKey {
  key: string;
  count: number;
}

export interface PatientsReport {
  period: ReportPeriod;
  /** Every day of the period. */
  rows: PatientsDay[];
  totals: PatientFigures;
  /** Keyed by sex; sorted by key. */
  registered_by_sex: CountByKey[];
}

export interface MedicineFigures {
  received: number;
  dispensed: number;
  /** Units handed back by patients, including ones written off. */
  returned: number;
  /** Net of stock-count corrections, + or -. */
  adjusted: number;
  /** Including unresellable returned units. */
  written_off: number;
  /** Units sent back to suppliers. */
  returned_to_supplier: number;
  /** Billed for what was dispensed (invoices not void). */
  dispensed_value: Money;
}

export interface MedicineActivity extends MedicineFigures {
  medicine_id: Uuid;
  name: string;
  strength: string;
  form: MedicineForm;
}

export interface PharmacyTotals {
  dispensations: number;
  patients_served: number;
  dispensed_value: Money;
}

export interface PharmacyReport {
  period: ReportPeriod;
  currency: string;
  /** Medicines with any stock movement in the period, by name, form and strength. */
  rows: MedicineActivity[];
  totals: PharmacyTotals;
}

export interface AuditEvent {
  id: Uuid;
  at: Instant;
  actor: PersonRef | null;
  action: string;
  resource_type: string | null;
  resource_id: string | null;
  patient_id: Uuid | null;
  details: Record<string, unknown> | null;
  request_id: string | null;
  ip: string | null;
}
