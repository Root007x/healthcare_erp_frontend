import type {
  AppointmentEventType,
  AppointmentKind,
  AppointmentStatus,
  ConsultationStatus,
  DiagnosisKind,
  EmploymentType,
  HistoryCategory,
  HistoryStatus,
  InvoiceStatus,
  MedicineForm,
  MovementKind,
  NoteKind,
  PaymentMethod,
  PrescriptionStatus,
  Route,
  ServiceCategory,
  Severity,
  Sex,
  StaffType,
} from "@/api/types";

/** Labels from guide section 7. Values are what the API sends; labels are what people read. */

export const appointmentStatusLabel: Record<AppointmentStatus, string> = {
  scheduled: "Booked",
  checked_in: "Waiting",
  in_consultation: "With the doctor",
  completed: "Completed",
  cancelled: "Cancelled",
  no_show: "No-show",
};

export const appointmentKindLabel: Record<AppointmentKind, string> = {
  scheduled: "Booked",
  walk_in: "Walk-in",
};

export const appointmentEventLabel: Record<AppointmentEventType, string> = {
  booked: "Booked",
  walked_in: "Walked in",
  rescheduled: "Rescheduled",
  cancelled: "Cancelled",
  checked_in: "Checked in",
  called: "Called in",
  completed: "Completed",
  no_show: "No-show",
};

export const consultationStatusLabel: Record<ConsultationStatus, string> = {
  draft: "Draft",
  signed: "Signed",
};

export const diagnosisKindLabel: Record<DiagnosisKind, string> = {
  primary: "Primary",
  secondary: "Secondary",
  provisional: "Provisional",
};

export const noteKindLabel: Record<NoteKind, string> = {
  doctor_note: "Doctor's note",
  nursing_note: "Nursing note",
  progress_note: "Progress note",
};

export const historyCategoryLabel: Record<HistoryCategory, string> = {
  allergy: "Allergy",
  chronic_condition: "Chronic condition",
  past_surgery: "Past surgery",
  current_medication: "Current medication",
  family_history: "Family history",
  immunization: "Immunization",
  other: "Other",
};

export const historyStatusLabel: Record<HistoryStatus, string> = {
  active: "Active",
  resolved: "Resolved",
  entered_in_error: "Entered in error",
};

export const severityLabel: Record<Severity, string> = {
  mild: "Mild",
  moderate: "Moderate",
  severe: "Severe",
  life_threatening: "Life-threatening",
};

export const prescriptionStatusLabel: Record<PrescriptionStatus, string> = {
  active: "Active",
  cancelled: "Cancelled",
};

export const routeLabel: Record<Route, string> = {
  oral: "Oral",
  sublingual: "Sublingual",
  intravenous: "Intravenous",
  intramuscular: "Intramuscular",
  subcutaneous: "Subcutaneous",
  topical: "Topical",
  inhaled: "Inhaled",
  nasal: "Nasal",
  ophthalmic: "Eye",
  otic: "Ear",
  rectal: "Rectal",
  other: "Other",
};

export const medicineForms: MedicineForm[] = [
  "tablet",
  "capsule",
  "syrup",
  "suspension",
  "injection",
  "infusion",
  "cream",
  "ointment",
  "drops",
  "inhaler",
  "suppository",
  "powder",
  "other",
];

export const medicineFormLabel = (f: MedicineForm) => f.charAt(0).toUpperCase() + f.slice(1);

export const invoiceStatusLabel: Record<InvoiceStatus, string> = {
  unpaid: "Unpaid",
  partially_paid: "Partly paid",
  paid: "Paid",
  void: "Void",
};

export const paymentMethodLabel: Record<PaymentMethod, string> = {
  cash: "Cash",
  card: "Card",
  mobile_banking: "Mobile banking",
  bank_transfer: "Bank transfer",
  other: "Other",
};

export const serviceCategoryLabel: Record<ServiceCategory, string> = {
  consultation: "Consultation",
  laboratory: "Laboratory",
  imaging: "Imaging",
  procedure: "Procedure",
  bed: "Bed",
  other: "Other",
};

export const movementKindLabel: Record<MovementKind, string> = {
  received: "Received",
  dispensed: "Dispensed",
  adjustment: "Stock count correction",
  write_off: "Written off",
};

export const sexLabel: Record<Sex, string> = {
  male: "Male",
  female: "Female",
  other: "Other",
  unknown: "Unknown",
};

export const bloodGroups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;

export const staffTypeLabel: Record<StaffType, string> = {
  doctor: "Doctor",
  nurse: "Nurse",
  receptionist: "Receptionist",
  pharmacist: "Pharmacist",
  accountant: "Accountant",
  lab_technician: "Lab technician",
  administrator: "Administrator",
  other: "Other",
};

export const employmentTypeLabel: Record<EmploymentType, string> = {
  full_time: "Full time",
  part_time: "Part time",
  visiting: "Visiting",
};

export const auditAreas = [
  "appointment",
  "audit",
  "auth",
  "clinical_note",
  "consultation",
  "department",
  "invoice",
  "leave",
  "medical_history",
  "medicine",
  "patient",
  "payment",
  "prescription",
  "refund",
  "role",
  "schedule",
  "service",
  "specialization",
  "staff",
  "stock",
  "user",
] as const;

/** Records that are switched off rather than deleted: "Inactive", one wording everywhere. */
export function activeStatusLabel(active: boolean) {
  return active ? "Active" : "Inactive";
}

/** Stock states of a medicine (guide 3.10). A row can be low and carry expired units at once. */
export type StockStatus = "in_stock" | "low" | "out" | "expired_on_shelf";

export const stockStatusLabel: Record<StockStatus, string> = {
  in_stock: "In stock",
  low: "Low stock",
  out: "Out of stock",
  expired_on_shelf: "Expired units on shelf",
};

/** Every state that applies to a stock row, most urgent first; `in_stock` when none. */
export function stockStatusesOf(row: { usable: number; expired: number; low: boolean }): StockStatus[] {
  const out: StockStatus[] = [];
  if (row.usable === 0) out.push("out");
  else if (row.low) out.push("low");
  if (row.expired > 0) out.push("expired_on_shelf");
  return out.length ? out : ["in_stock"];
}

/** Guide 5.1: what each permission lets a person do. */
export const permissionMeaning: Record<string, string> = {
  "users:read": "View staff accounts",
  "users:manage": "Invite, update and deactivate accounts, assign their roles, resend invitations, sign users out",
  "roles:read": "View roles and the list of permissions",
  "roles:manage": "Create, rename and delete roles, change their permissions",
  "departments:read": "View departments and specializations",
  "departments:manage": "Create and change departments and specializations",
  "staff:read": "View staff records, doctor profiles and the doctor directory",
  "staff:manage": "Create and change staff records and doctor profiles, link accounts",
  "schedules:read": "View doctors' weekly schedules and leave",
  "schedules:manage": "Change schedules, record and cancel leave",
  "patients:read": "Find patients and view identity and contact details",
  "patients:manage": "Register patients and change their details",
  "medical_history:read": "View medical history (every view is audited)",
  "medical_history:write": "Record and revise medical history",
  "appointments:read": "View appointments, free slots and doctors' queues",
  "appointments:manage": "Book, reschedule, cancel, check in, add walk-ins; run any doctor's queue",
  "consultations:read": "View consultations, their versions and clinical notes (audited)",
  "consultations:write": "Write and sign consultations, for your own appointments as the doctor",
  "clinical_notes:write": "Add clinical notes",
  "medicines:read": "View the medicine catalogue",
  "medicines:manage": "Add and change medicines (not their price)",
  "medicines:price": "Set and change medicines' selling prices",
  "prescriptions:read": "View prescriptions (audited)",
  "prescriptions:write": "Issue and cancel prescriptions, for your own consultations as the doctor",
  "services:read": "View the price list",
  "services:manage": "Add services and change prices",
  "billing:read": "View invoices, payments, refunds and balances",
  "billing:collect": "Issue invoices and take payments",
  "billing:discount": "Give discounts on invoices",
  "billing:refund": "Refund payments and void invoices",
  "pharmacy:read": "View stock, batches, the ledger and stock alerts",
  "pharmacy:manage": "Receive stock, adjust and write off; see the pharmacy report; receive the daily stock alert email",
  "pharmacy:dispense": "Dispense against prescriptions",
  "audit:read": "Search the audit log",
  "reports:financial": "Revenue report and the dashboard's money figures",
  "reports:operational": "Appointments, patients and pharmacy reports, and the dashboard",
};

export const areaLabel: Record<string, string> = {
  users: "Accounts",
  roles: "Roles",
  departments: "Departments and specializations",
  staff: "Staff",
  schedules: "Schedules and leave",
  patients: "Patients",
  medical_history: "Medical history",
  appointments: "Appointments and queues",
  consultations: "Consultations",
  clinical_notes: "Clinical notes",
  medicines: "Medicine catalogue",
  prescriptions: "Prescriptions",
  services: "Price list",
  billing: "Billing",
  pharmacy: "Pharmacy stock",
  audit: "Audit log",
  reports: "Reports and dashboard",
};

export function humanize(code: string) {
  const s = code.replace(/[_.:]/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function options<T extends string>(labels: Record<T, string>) {
  return (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));
}
