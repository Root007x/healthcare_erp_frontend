import type {
  FluidIntakeKind,
  FluidOutputKind,
  WardDoseStatus,
  WardNoteKind,
  AdmissionStatus,
  DischargeOutcome,
  AppointmentEventType,
  BodySide,
  ImagingItemStatus,
  ImagingModality,
  LabAgeUnit,
  LabItemStatus,
  ParameterKind,
  ResultFlag,
  SampleType,
  CertificateKind,
  FollowUpState,
  ReferralState,
  ReferralUrgency,
  AppointmentKind,
  AppointmentStatus,
  CreditKind,
  ConsultationStatus,
  DiagnosisKind,
  EmploymentType,
  HistoryCategory,
  HistoryStatus,
  InvoiceStatus,
  MedicineForm,
  MovementKind,
  NoteKind,
  AdjustmentKind,
  ClaimStatus,
  PayerKind,
  PaymentMethod,
  PrescriptionStatus,
  Route,
  ServiceCategory,
  Severity,
  Sex,
  StaffType,
  PurchaseOrderStatus,
  SupplierReturnReason,
  AgeStep,
  AttachmentKind,
  BirthOutcome,
  ConsentKind,
  ConsentSigner,
  ConsentStatus,
  DeathManner,
  DeathPlace,
  DeliveryMethod,
  DoseStatus,
  SmsKind,
  SmsStatus,
  VaccinationSite,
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
  marked_urgent: "Marked urgent",
  urgency_cleared: "Urgency cleared",
  returned_to_queue: "Wasn't there when called",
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
  awaiting_payer: "Waiting for insurer",
  paid: "Paid",
  void: "Void",
};

export const paymentMethodLabel: Record<PaymentMethod, string> = {
  cash: "Cash",
  card: "Card",
  mobile_banking: "Mobile banking",
  bank_transfer: "Bank transfer",
  other: "Other",
  deposit: "From deposit",
};

/** Credit note kinds (guide 3.9), with what each is for. */
export const creditKindLabel: Record<CreditKind, string> = {
  correction: "Correction",
  discount: "Discount",
  written_off: "Written off",
};
export const creditKindHint: Record<CreditKind, string> = {
  correction: "Billed wrongly, or not done.",
  discount: "Given after the bill was issued.",
  written_off: "A debt the patient won't pay; at most what is still owed.",
};

export const claimStatusLabel: Record<ClaimStatus, string> = {
  open: "Outstanding",
  settled: "Settled",
  handed_back: "Handed back",
};

/** What became of money a payer didn't pay (guide 3.9). */
export const adjustmentKindLabel: Record<AdjustmentKind, string> = {
  back_to_patient: "Back to the patient",
  written_off: "Written off",
};

export const payerKindLabel: Record<PayerKind, string> = {
  insurance: "Insurance",
  corporate: "Company",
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
  returned: "Returned by patient",
  adjustment: "Stock count correction",
  write_off: "Written off",
  supplier_return: "Returned to supplier",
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

/** The first part of every audited action ("payment" in "payment.received"). */
export const auditAreas = [
  "admission",
  "appointment",
  "attachment",
  "audit",
  "auth",
  "bed",
  "birth",
  "cash_shift",
  "certificate",
  "claim",
  "clinical_note",
  "consent",
  "consultation",
  "credit_note",
  "death",
  "delivery",
  "department",
  "deposit",
  "discharge_summary",
  "dispensation",
  "doctor_payout",
  "fluids",
  "imaging_exam",
  "imaging_order",
  "imaging_report",
  "immunization",
  "invoice",
  "lab_order",
  "lab_result",
  "lab_test",
  "leave",
  "medical_history",
  "medication_chart",
  "medication_dose",
  "medication_order",
  "medicine",
  "patient",
  "payer",
  "payer_payment",
  "payment",
  "pharmacy",
  "policy",
  "prescription",
  "prescription_template",
  "purchase_order",
  "referral",
  "referral_letter",
  "refund",
  "role",
  "schedule",
  "service",
  "specialization",
  "staff",
  "stock",
  "supplier",
  "supplier_invoice",
  "supplier_payment",
  "supplier_return",
  "user",
  "vaccination_schedule",
  "vaccine",
  "vitals",
  "ward",
  "ward_note",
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

/**
 * Guide 5.1: what each permission lets a person do, in the order the backend lists them.
 * The mock API builds `GET /permissions` from this list too.
 */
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
  "patients:merge": "Merge a patient registered twice into the record that stays",
  "patients:export": "Export a patient's whole record as PDF or JSON, with patients:read (every export is audited)",
  "attachments:read": "View and download files on patients' records (every view is audited)",
  "attachments:write": "Upload files to patients' records; withdraw wrong ones (with attachments:read)",
  "medical_history:read": "View medical history (every view is audited)",
  "medical_history:write": "Record and revise medical history",
  "vitals:read": "View patients' vital signs (every view is audited)",
  "vitals:write": "Record patients' vital signs and withdraw your own mistaken ones",
  "immunizations:read": "View patients' vaccinations and the doses they are due (every view is audited)",
  "immunizations:write": "Record vaccinations given (or from a card) and withdraw your own mistaken ones",
  "vaccines:manage": "Keep the vaccine list and the vaccination schedules",
  "consents:read": "View patients' consents and refusals (every view is audited)",
  "consents:write": "Record consents and refusals, and their withdrawal",
  "vital_records:read": "View birth and death records and print their notifications (every view is audited)",
  "births:record": "Record births and cancel your own",
  "deaths:certify": "Certify deaths as a doctor and cancel your own",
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
  "billing:discount": "Give discounts on invoices and issue credit notes",
  "billing:refund": "Refund payments and void invoices",
  "cash_shifts:manage": "See all cashiers' shifts and close a shift for a cashier who left",
  "payouts:read": "See every doctor's fee earnings and payouts",
  "payouts:manage": "Pay doctors their share of the fees",
  "payers:read": "View insurers and companies, patients' policies, claims and payments",
  "payers:manage": "Add and change insurers and companies that pay patients' bills",
  "claims:manage": "Record patients' policies and bill insurers and companies",
  "claims:settle": "Record insurers' and companies' payments, hand claims back to patients, print statements",
  "lab:read": "View lab orders and verified results (audited)",
  "lab:order": "Order lab tests; cancel tests without results",
  "lab:process": "Collect samples, enter results, see them before verification",
  "lab:verify": "Verify results someone else entered",
  "lab:manage": "Keep the lab test catalogue",
  "imaging:read": "View imaging orders and signed reports (audited)",
  "imaging:order": "Order imaging exams; cancel exams without a report",
  "imaging:perform": "The imaging worklist: do exams, draft reports, see unsigned ones",
  "imaging:report": "Write imaging reports and, as a doctor, sign them",
  "imaging:manage": "Keep the imaging exam catalogue",
  "pharmacy:read": "View stock, batches, the ledger and stock alerts",
  "pharmacy:manage": "Receive stock, adjust and write off; see the pharmacy report; receive the daily stock alert email",
  "pharmacy:dispense": "Dispense against prescriptions",
  "purchasing:order": "Write purchase orders to suppliers and close them",
  "purchasing:approve": "Approve or reject purchase orders written by someone else",
  "purchasing:bill": "Record and cancel suppliers' invoices; see what suppliers are owed",
  "purchasing:pay": "Pay suppliers (cash from your open cash shift); see what suppliers are owed",
  "wards:manage": "Add and change wards and beds",
  "admissions:read": "View the bed board, admissions and their bed history",
  "admissions:manage": "Admit patients, move them between beds, discharge them",
  "inpatient_care:read": "Read a stay's ward notes, fluid chart, medicine chart and discharge summary (audited)",
  "nursing:write": "Write nursing notes, keep the fluid chart and chart medicine doses on a stay",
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
  attachments: "Patient files",
  medical_history: "Medical history",
  vitals: "Vital signs",
  immunizations: "Vaccinations",
  vaccines: "Vaccine list and schedules",
  consents: "Consents",
  vital_records: "Births and deaths",
  births: "Births and deaths",
  deaths: "Births and deaths",
  appointments: "Appointments and queues",
  consultations: "Consultations",
  clinical_notes: "Clinical notes",
  medicines: "Medicine catalogue",
  prescriptions: "Prescriptions",
  lab: "Laboratory",
  imaging: "Imaging",
  services: "Price list",
  billing: "Billing",
  cash_shifts: "Cash shifts",
  payouts: "Doctor payouts",
  payers: "Insurers and companies",
  claims: "Claims",
  pharmacy: "Pharmacy stock",
  purchasing: "Purchasing",
  wards: "Wards and beds",
  admissions: "Admissions",
  inpatient_care: "Ward care",
  nursing: "Ward care",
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

export const purchaseOrderStatusLabel: Record<PurchaseOrderStatus, string> = {
  draft: "Draft",
  submitted: "Waiting for approval",
  approved: "Approved",
  closed: "Closed",
  cancelled: "Cancelled",
};

export const supplierReturnReasonLabel: Record<SupplierReturnReason, string> = {
  expired: "Expired",
  damaged: "Damaged",
  wrong_item: "Wrong item sent",
  recalled: "Recalled",
  other: "Other",
};

export const followUpStateLabel: Record<FollowUpState, string> = {
  due: "Due",
  booked: "Booked",
  attended: "Attended",
  missed: "Missed",
};

export const referralStateLabel: Record<ReferralState, string> = {
  pending: "Not booked",
  booked: "Booked",
  seen: "Seen",
  cancelled: "Cancelled",
};

export const referralUrgencyLabel: Record<ReferralUrgency, string> = {
  routine: "Routine",
  urgent: "Urgent",
};

export const certificateKindLabel: Record<CertificateKind, string> = {
  sick_leave: "Sick leave",
  fitness: "Fitness to return",
  attendance: "Attendance",
};

export const smsKindLabel: Record<SmsKind, string> = {
  appointment_reminder: "Appointment reminder",
  appointment_moved: "Appointment moved",
  follow_up_reminder: "Follow-up reminder",
  lab_report_ready: "Lab report ready",
  imaging_report_ready: "Imaging report ready",
};

export const smsStatusLabel: Record<SmsStatus, string> = {
  pending: "Waiting to send",
  sent: "Sent",
  failed: "Failed",
};

export const doseStatusLabel: Record<DoseStatus, string> = {
  given: "Given",
  overdue: "Overdue",
  due: "Due",
  upcoming: "Upcoming",
  no_birth_date: "Needs a birth date",
};

export const vaccinationSiteLabel: Record<VaccinationSite, string> = {
  left_arm: "Left arm",
  right_arm: "Right arm",
  left_thigh: "Left thigh",
  right_thigh: "Right thigh",
  oral: "By mouth",
  other: "Other",
};

export const ageStepLabel: Record<AgeStep, string> = {
  days: "days",
  weeks: "weeks",
  months: "months",
  years: "years",
};

export const consentKindLabel: Record<ConsentKind, string> = {
  admission: "Admission",
  surgery: "Surgery",
  anaesthesia: "Anaesthesia",
  blood_transfusion: "Blood transfusion",
  procedure: "Procedure",
  other: "Other",
};

export const consentStatusLabel: Record<ConsentStatus, string> = {
  granted: "Granted",
  refused: "Refused",
  withdrawn: "Withdrawn",
  entered_in_error: "Recorded by mistake",
};

export const consentSignerLabel: Record<ConsentSigner, string> = {
  patient: "The patient",
  representative: "A representative",
};

export const birthOutcomeLabel: Record<BirthOutcome, string> = {
  live_birth: "Live birth",
  stillbirth: "Stillbirth",
};

export const deliveryMethodLabel: Record<DeliveryMethod, string> = {
  vaginal: "Vaginal",
  assisted: "Assisted (forceps or vacuum)",
  caesarean: "Caesarean",
};

export const deathPlaceLabel: Record<DeathPlace, string> = {
  inpatient: "On a ward (inpatient)",
  emergency: "In the emergency department",
  outpatient: "In outpatients",
  dead_on_arrival: "Dead on arrival",
};

export const deathMannerLabel: Record<DeathManner, string> = {
  natural: "Natural",
  accident: "Accident",
  suicide: "Suicide",
  homicide: "Homicide",
  pending_investigation: "Pending investigation",
  undetermined: "Undetermined",
};

export const attachmentKindLabel: Record<AttachmentKind, string> = {
  outside_report: "Outside report",
  imaging: "Imaging report or film",
  discharge_summary: "Discharge summary",
  referral_note: "Referral note",
  identity: "ID copy",
  consent_form: "Signed consent form",
  other: "Other",
};

export const sampleTypeLabel: Record<SampleType, string> = {
  blood: "Blood",
  urine: "Urine",
  stool: "Stool",
  sputum: "Sputum",
  swab: "Swab",
  body_fluid: "Body fluid",
  other: "Other",
};

export const parameterKindLabel: Record<ParameterKind, string> = {
  numeric: "Number",
  text: "Text",
};

export const labAgeUnitLabel: Record<LabAgeUnit, string> = {
  days: "Days",
  months: "Months",
  years: "Years",
};

export const labItemStatusLabel: Record<LabItemStatus, string> = {
  ordered: "Waiting for the sample",
  collected: "Waiting for results",
  entered: "Waiting for verification",
  verified: "Verified",
  cancelled: "Cancelled",
};

export const resultFlagLabel: Record<ResultFlag, string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
};

export const priorityLabel: Record<"routine" | "urgent", string> = {
  routine: "Routine",
  urgent: "Urgent",
};

export const admissionStatusLabel: Record<AdmissionStatus, string> = {
  admitted: "Admitted",
  discharged: "Discharged",
  cancelled: "Cancelled",
};

export const dischargeOutcomeLabel: Record<DischargeOutcome, string> = {
  recovered: "Recovered",
  referred: "Referred",
  left_against_advice: "Left against advice",
  died: "Died",
};

export const wardNoteKindLabel: Record<WardNoteKind, string> = { round: "Ward round", nursing: "Nursing" };

export const wardDoseStatusLabel: Record<WardDoseStatus, string> = { given: "Given", held: "Held", refused: "Refused" };

export const fluidIntakeLabel: Record<FluidIntakeKind, string> = {
  oral: "Oral",
  intravenous: "IV",
  tube_feed: "Tube feed",
  other_intake: "Other intake",
};
export const fluidOutputLabel: Record<FluidOutputKind, string> = {
  urine: "Urine",
  vomit: "Vomit",
  drain: "Drain",
  stool: "Stool",
  other_output: "Other output",
};
export const fluidKindLabel = { ...fluidIntakeLabel, ...fluidOutputLabel };

export const imagingItemStatusLabel: Record<ImagingItemStatus, string> = {
  ordered: "Waiting for the exam",
  performed: "Waiting for the report",
  reported: "Waiting for signature",
  signed: "Signed",
  cancelled: "Cancelled",
};

export const imagingModalityLabel: Record<ImagingModality, string> = {
  xray: "X-ray",
  ultrasound: "Ultrasound",
  ct: "CT",
  mri: "MRI",
  mammography: "Mammography",
  fluoroscopy: "Fluoroscopy",
  other: "Other",
};

export const bodySideLabel: Record<BodySide, string> = {
  left: "Left",
  right: "Right",
};
