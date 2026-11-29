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
  | "no_show";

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
  reason_for_visit: string | null;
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
  is_active: boolean;
}

export type InvoiceStatus = "unpaid" | "partially_paid" | "paid" | "void";
export type PaymentMethod = "cash" | "card" | "mobile_banking" | "bank_transfer" | "other";

/** An invoice line (backend `InvoiceItemPublic`): a catalogue service or a dispensed medicine. */
export interface InvoiceLine {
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
  items: InvoiceLine[];
  subtotal: Money;
  discount_amount: Money;
  discount_reason: string | null;
  total: Money;
  paid: Money;
  refunded: Money;
  balance: Money;
  status: InvoiceStatus;
  currency: string;
  issued_by: PersonRef;
  issued_at: Instant;
  /** Set once the invoice is void. */
  void: InvoiceVoid | null;
  payments: Payment[];
}

/** Why, when and by whom an invoice was voided (backend `InvoiceVoidPublic`). */
export interface InvoiceVoid {
  reason: string;
  voided_by: PersonRef;
  voided_at: Instant;
}

export interface PaymentReceipt {
  invoice_number: string;
  invoice_total: Money;
  balance_after: Money;
  currency: string;
  payment: Payment;
}

export interface RefundReceipt {
  invoice_number: string;
  invoice_total: Money;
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
  balance: Money;
  issued_at: Instant;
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
  unit_price: Money | null;
  reorder_level: number;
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
}

/** `GET /pharmacy/expiring` (backend `ExpiringBatch`), soonest first. */
export interface ExpiringBatch {
  batch: Batch;
  expired: boolean;
  /** Negative once expired. */
  days_left: number;
}

export type MovementKind = "received" | "dispensed" | "adjustment" | "write_off";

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
  prescription_item_id: Uuid;
  medicine: MedicineRef;
  batch_number: string;
  expiry_date: Day;
  quantity: number;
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
  prescription_id: Uuid;
  /** Raised for exactly what was handed over. */
  invoice: InvoiceReference;
  items: DispensedFromBatch[];
  dispensed_by: PersonRef;
  dispensed_at: Instant;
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
  payments: number;
  collected: Money;
  refunds: number;
  refunded: Money;
  /** collected - refunded; may be negative. */
  net_collected: Money;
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
  /** Net of stock-count corrections, + or -. */
  adjusted: number;
  written_off: number;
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
