/**
 * Static catalogues for the seed. Everything here is fictional: people, phone numbers,
 * registration numbers and addresses are made up for the demo.
 */
import type {
  DiagnosisKind,
  LabRange,
  ParameterKind,
  SampleType,
  EmploymentType,
  HistoryCategory,
  MedicineForm,
  Permission,
  Route,
  ServiceCategory,
  Severity,
  StaffType,
} from "@/api/types";
import { permissionMeaning } from "@/lib/labels";

/* ------------------------------------------------------- permissions */

export const PERMISSIONS: Permission[] = Object.entries(permissionMeaning).map(([code, description]) => ({
  code,
  description,
}));

/* ------------------------------------------------------------- roles */

export interface RoleFixture {
  name: string;
  description: string;
  is_system: boolean;
  permissions: string[];
}

export const ROLES: RoleFixture[] = [
  {
    name: "super_admin",
    description: "Every permission, including future ones. System role.",
    is_system: true,
    permissions: PERMISSIONS.map((p) => p.code),
  },
  {
    name: "admin",
    description: "Hospital administration: accounts, structure, staff, schedules, prices and reports",
    is_system: false,
    permissions: [
      "users:read", "users:manage", "roles:read", "roles:manage", "departments:read", "departments:manage",
      "staff:read", "staff:manage", "schedules:read", "schedules:manage", "patients:read", "patients:manage",
      "appointments:read", "appointments:manage", "medicines:read", "medicines:manage", "medicines:price",
      "services:read", "services:manage", "billing:read", "cash_shifts:manage", "purchasing:approve",
      "reports:financial", "reports:operational", "wards:manage", "admissions:read", "payouts:read",
      "vaccines:manage", "payers:read", "payers:manage",
    ],
  },
  {
    name: "doctor",
    description: "Doctors: their queue, consultations, prescriptions and patients' medical history",
    is_system: false,
    permissions: [
      "departments:read", "staff:read", "schedules:read", "patients:read", "medical_history:read",
      "medical_history:write", "appointments:read", "consultations:read", "consultations:write",
      "clinical_notes:write", "medicines:read", "prescriptions:read", "prescriptions:write", "pharmacy:read",
      "admissions:read", "attachments:read", "attachments:write", "patients:export", "immunizations:read",
      "immunizations:write", "consents:read", "consents:write", "vital_records:read", "births:record",
      "deaths:certify", "lab:read", "lab:order", "imaging:read", "imaging:order", "inpatient_care:read",
      "vitals:read", "vitals:write",
    ],
  },
  {
    name: "nurse",
    description: "Nurses: patient charts, medical history and nursing notes",
    is_system: false,
    permissions: [
      "departments:read", "staff:read", "schedules:read", "patients:read", "medical_history:read",
      "medical_history:write", "appointments:read", "consultations:read", "clinical_notes:write",
      "medicines:read", "prescriptions:read", "pharmacy:read", "admissions:read", "admissions:manage",
      "attachments:read", "attachments:write", "immunizations:read", "immunizations:write", "consents:read",
      "consents:write", "vital_records:read", "births:record", "lab:read", "imaging:read",
      "inpatient_care:read", "nursing:write", "vitals:read", "vitals:write",
    ],
  },
  {
    name: "receptionist",
    description: "Front desk: patients, bookings, check-in, invoices and payments",
    is_system: false,
    permissions: [
      "departments:read", "staff:read", "schedules:read", "patients:read", "patients:manage",
      "appointments:read", "appointments:manage", "services:read", "billing:read", "billing:collect",
      "admissions:read", "admissions:manage", "attachments:write", "payers:read", "claims:manage",
      "lab:order", "imaging:order",
    ],
  },
  {
    name: "pharmacist",
    description: "Pharmacy: stock, batches, the medicine catalogue and dispensing",
    is_system: false,
    permissions: [
      "patients:read", "medicines:read", "medicines:manage", "prescriptions:read", "pharmacy:read",
      "pharmacy:manage", "pharmacy:dispense", "purchasing:order",
    ],
  },
  {
    name: "accountant",
    description: "Accounts: price list, invoices, payments, refunds, discounts and the revenue report",
    is_system: false,
    permissions: [
      "services:read", "services:manage", "billing:read", "billing:collect", "billing:discount",
      "billing:refund", "reports:financial", "medicines:price", "admissions:read", "payouts:read",
      "payouts:manage", "purchasing:bill", "purchasing:pay", "payers:read", "claims:manage", "claims:settle",
    ],
  },
  {
    name: "auditor",
    description: "Reviews the audit log",
    is_system: false,
    permissions: ["audit:read"],
  },
  {
    name: "lab_technician",
    description: "Laboratory: collect samples and enter results",
    is_system: false,
    permissions: ["patients:read", "lab:read", "lab:process"],
  },
  {
    name: "pathologist",
    description: "Laboratory: verify results and keep the test catalogue",
    is_system: false,
    permissions: ["patients:read", "lab:read", "lab:process", "lab:verify", "lab:manage"],
  },
  {
    name: "radiographer",
    description: "Imaging: do exams and draft reports",
    is_system: false,
    permissions: ["patients:read", "imaging:read", "imaging:perform"],
  },
  {
    name: "radiologist",
    description: "Imaging: write and sign reports, keep the exam catalogue",
    is_system: false,
    permissions: ["patients:read", "imaging:read", "imaging:perform", "imaging:report", "imaging:manage"],
  },
];

/* --------------------------------------------------------- structure */

export const DEPARTMENTS = [
  { code: "MED", name: "Medicine", description: "General adult medicine outpatients and wards", location: "Block A, 2nd floor", phone: "+880 2 5500 0101", active: true },
  { code: "CARD", name: "Cardiology", description: "Heart clinic, ECG and echocardiography", location: "Block B, 3rd floor", phone: "+880 2 5500 0102", active: true },
  { code: "PAED", name: "Paediatrics", description: "Children's outpatients and immunisation", location: "Block A, 1st floor", phone: "+880 2 5500 0103", active: true },
  { code: "EMR", name: "Emergency", description: "24-hour emergency and casualty", location: "Ground floor, east entrance", phone: "+880 2 5500 0199", active: true },
  { code: "ORTH", name: "Orthopaedics", description: "Bones, joints and fracture clinic", location: "Block C, 1st floor", phone: "+880 2 5500 0105", active: true },
  { code: "DERM", name: "Dermatology", description: "Skin clinic (closed for refurbishment)", location: "Block C, 2nd floor", phone: null, active: false },
] as const;

export const SPECIALIZATIONS = [
  { name: "Internal Medicine", description: "Adult general medicine", active: true },
  { name: "Diabetology", description: "Diabetes and metabolic disorders", active: true },
  { name: "Cardiology", description: "Heart and circulation", active: true },
  { name: "Paediatrics", description: "Medicine for children", active: true },
  { name: "Neonatology", description: "Newborn care", active: true },
  { name: "Emergency Medicine", description: "Acute and emergency care", active: true },
  { name: "Orthopaedic Surgery", description: "Bones, joints and trauma", active: true },
  { name: "Tropical Medicine", description: "No longer offered", active: false },
] as const;

/* ------------------------------------------------------------- staff */

export interface ScheduleFixture {
  /** Days off counted from today's weekday (1..6), so today is always a working day. */
  offsets: number[];
  department: string;
  start: string;
  end: string;
  slot: number;
}

export interface DoctorFixture {
  name: string;
  email: string | null;
  designation: string;
  employment: EmploymentType;
  regNo: string;
  qualifications: string;
  bio: string;
  specializations: string[];
  departments: string[];
  /** Administrative home department code. */
  home: string;
  fee: string;
  blocks: ScheduleFixture[];
  active?: boolean;
  /** Days today has activity for this doctor (seed). */
  busy: "demo" | "high" | "medium" | "low" | "none";
}

const allBut = (...off: number[]) => off;

export const DOCTORS: DoctorFixture[] = [
  {
    name: "Dr Farhana Rahman",
    email: "doctor@demo.test",
    designation: "Consultant, Medicine",
    employment: "full_time",
    regNo: "BMDC-A-31042",
    qualifications: "MBBS, FCPS (Medicine)",
    bio: "Adult medicine with an interest in diabetes and hypertension.",
    specializations: ["Internal Medicine", "Diabetology"],
    departments: ["MED"],
    home: "MED",
    fee: "800.00",
    blocks: [
      { offsets: allBut(5), department: "MED", start: "09:00", end: "13:00", slot: 15 },
      { offsets: allBut(2, 4, 5), department: "MED", start: "16:00", end: "20:00", slot: 15 },
    ],
    busy: "demo",
  },
  {
    name: "Dr Kamrul Hasan",
    email: "kamrul.hasan@demo.test",
    designation: "Associate Professor, Cardiology",
    employment: "full_time",
    regNo: "BMDC-A-22817",
    qualifications: "MBBS, MD (Cardiology)",
    bio: "Interventional cardiologist.",
    specializations: ["Cardiology"],
    departments: ["CARD"],
    home: "CARD",
    fee: "1200.00",
    blocks: [{ offsets: allBut(2), department: "CARD", start: "10:00", end: "14:00", slot: 20 }],
    busy: "high",
  },
  {
    name: "Dr Nusrat Jahan",
    email: "nusrat.jahan@demo.test",
    designation: "Consultant, Paediatrics",
    employment: "full_time",
    regNo: "BMDC-A-40388",
    qualifications: "MBBS, DCH, FCPS (Paediatrics)",
    bio: "General paediatrics and newborn follow-up.",
    specializations: ["Paediatrics", "Neonatology"],
    departments: ["PAED"],
    home: "PAED",
    fee: "700.00",
    blocks: [
      { offsets: allBut(3), department: "PAED", start: "09:00", end: "13:00", slot: 15 },
      { offsets: allBut(1, 2, 3, 5), department: "PAED", start: "17:00", end: "20:00", slot: 15 },
    ],
    busy: "medium",
  },
  {
    name: "Dr Tanvir Ahmed",
    email: "tanvir.ahmed@demo.test",
    designation: "Emergency Medical Officer",
    employment: "full_time",
    regNo: "BMDC-A-51220",
    qualifications: "MBBS, MCPS (Emergency Medicine)",
    bio: "Emergency and acute care.",
    specializations: ["Emergency Medicine"],
    departments: ["EMR"],
    home: "EMR",
    fee: "500.00",
    blocks: [
      { offsets: allBut(4), department: "EMR", start: "08:00", end: "14:00", slot: 10 },
      { offsets: allBut(4, 5, 6), department: "EMR", start: "14:00", end: "22:00", slot: 10 },
    ],
    busy: "medium",
  },
  {
    name: "Dr Shahida Akter",
    email: "shahida.akter@demo.test",
    designation: "Consultant, Orthopaedics",
    employment: "full_time",
    regNo: "BMDC-A-28761",
    qualifications: "MBBS, MS (Orthopaedics)",
    bio: "Joint replacement and sports injuries.",
    specializations: ["Orthopaedic Surgery"],
    departments: ["ORTH"],
    home: "ORTH",
    fee: "1000.00",
    blocks: [
      { offsets: allBut(5), department: "ORTH", start: "10:00", end: "13:00", slot: 20 },
      { offsets: allBut(1, 3, 5), department: "ORTH", start: "15:00", end: "19:00", slot: 20 },
    ],
    busy: "medium",
  },
  {
    name: "Dr Mahbubur Rahman",
    email: "mahbubur.rahman@demo.test",
    designation: "Medical Officer",
    employment: "full_time",
    regNo: "BMDC-A-55102",
    qualifications: "MBBS",
    bio: "Medicine outpatients and emergency cover.",
    specializations: ["Internal Medicine", "Emergency Medicine"],
    departments: ["MED", "EMR"],
    home: "MED",
    fee: "500.00",
    blocks: [
      { offsets: allBut(6), department: "MED", start: "14:00", end: "18:00", slot: 15 },
      { offsets: allBut(1, 2, 3, 6), department: "EMR", start: "18:00", end: "21:00", slot: 15 },
    ],
    busy: "low",
  },
  {
    name: "Dr Sabrina Chowdhury",
    email: "sabrina.chowdhury@demo.test",
    designation: "Visiting Consultant, Cardiology",
    employment: "visiting",
    regNo: "BMDC-A-19934",
    qualifications: "MBBS, FCPS (Medicine), MD (Cardiology)",
    bio: "Heart failure clinic, two evenings a week.",
    specializations: ["Cardiology", "Internal Medicine"],
    departments: ["CARD"],
    home: "CARD",
    fee: "1500.00",
    blocks: [{ offsets: allBut(1, 2, 4, 5, 6), department: "CARD", start: "16:00", end: "20:00", slot: 30 }],
    busy: "low",
  },
  {
    name: "Dr Arif Hossain",
    email: "arif.hossain@demo.test",
    designation: "Registrar, Orthopaedics",
    employment: "part_time",
    regNo: "BMDC-A-47015",
    qualifications: "MBBS, D-Ortho",
    bio: "Fracture clinic and emergency orthopaedics.",
    specializations: ["Orthopaedic Surgery", "Emergency Medicine"],
    departments: ["ORTH", "EMR"],
    home: "ORTH",
    fee: "600.00",
    blocks: [{ offsets: allBut(2, 4, 6), department: "ORTH", start: "09:00", end: "12:00", slot: 15 }],
    busy: "none",
  },
  {
    name: "Dr Rezaul Karim",
    email: null,
    designation: "Former Consultant, Medicine",
    employment: "full_time",
    regNo: "BMDC-A-08812",
    qualifications: "MBBS, FCPS (Medicine)",
    bio: "Retired.",
    specializations: ["Internal Medicine"],
    departments: ["MED"],
    home: "MED",
    fee: "800.00",
    blocks: [],
    active: false,
    busy: "none",
  },
];

export interface StaffFixture {
  name: string;
  type: StaffType;
  designation: string;
  department: string | null;
  email: string | null;
  role: string | null;
  employment: EmploymentType;
  active?: boolean;
}

export const OTHER_STAFF: StaffFixture[] = [
  { name: "Shirin Sultana", type: "nurse", designation: "Senior Staff Nurse", department: "MED", email: "nurse@demo.test", role: "nurse", employment: "full_time" },
  { name: "Rokeya Begum", type: "nurse", designation: "Staff Nurse", department: "EMR", email: "rokeya.begum@demo.test", role: "nurse", employment: "full_time" },
  { name: "Joynal Abedin", type: "nurse", designation: "Staff Nurse", department: "PAED", email: null, role: null, employment: "full_time" },
  { name: "Mitu Das", type: "receptionist", designation: "Front Desk Officer", department: null, email: "frontdesk@demo.test", role: "receptionist", employment: "full_time" },
  { name: "Habibur Rahman", type: "pharmacist", designation: "Chief Pharmacist", department: null, email: "pharmacist@demo.test", role: "pharmacist", employment: "full_time" },
  { name: "Selina Parvin", type: "accountant", designation: "Accounts Officer", department: null, email: "accountant@demo.test", role: "accountant", employment: "full_time" },
  { name: "Imran Kabir", type: "administrator", designation: "Hospital Manager", department: null, email: "manager@demo.test", role: "admin", employment: "full_time" },
  { name: "Anwar Hossain", type: "lab_technician", designation: "Laboratory Technologist", department: null, email: null, role: null, employment: "full_time" },
  { name: "Rubel Mia", type: "receptionist", designation: "Front Desk Officer", department: null, email: "rubel.mia@demo.test", role: "receptionist", employment: "full_time", active: false },
];

/** Accounts with no staff record. */
export const EXTRA_ACCOUNTS = [
  { email: "admin@demo.test", name: "Demo Administrator", role: "super_admin", active: true, verified: true },
  { email: "auditor@demo.test", name: "Nasrin Akhter", role: "auditor", active: true, verified: true },
  { email: "nadia.islam@demo.test", name: "Nadia Islam", role: "nurse", active: true, verified: false },
] as const;

/* ----------------------------------------------------------- patients */

export const MALE_FIRST = [
  "Abdul", "Rafiqul", "Shafiqul", "Jahangir", "Mizanur", "Anisur", "Mostafa", "Sohel", "Rakib", "Tanvir",
  "Nazmul", "Kamal", "Sajid", "Fahim", "Rashed", "Mahfuz", "Tariq", "Rubel", "Arman", "Ehsan",
  "Mamun", "Rayhan", "Zubair", "Asif", "Shakil",
];
export const FEMALE_FIRST = [
  "Ayesha", "Fatema", "Nasima", "Rehana", "Sharmin", "Taslima", "Ruma", "Moushumi", "Lipi", "Farzana",
  "Sumaiya", "Tahmina", "Jannatul", "Nusrat", "Sadia", "Mahmuda", "Shapla", "Rina", "Laila", "Anika",
  "Tania", "Sabina", "Kulsum", "Hosne", "Mim",
];
export const LAST = [
  "Hossain", "Islam", "Rahman", "Ahmed", "Akter", "Begum", "Khatun", "Uddin", "Miah", "Chowdhury",
  "Sarkar", "Talukder", "Bhuiyan", "Siddique", "Karim", "Haque", "Sheikh", "Mondal", "Alam", "Biswas",
];
export const AREAS = [
  "Mirpur 10, Dhaka", "Dhanmondi, Dhaka", "Uttara Sector 7, Dhaka", "Mohammadpur, Dhaka", "Badda, Dhaka",
  "Rampura, Dhaka", "Savar, Dhaka", "Tongi, Gazipur", "Narayanganj Sadar", "Keraniganj, Dhaka",
];
export const RELATIONSHIPS = ["Spouse", "Father", "Mother", "Son", "Daughter", "Brother", "Sister"];

/* ---------------------------------------------------- medical history */

export interface HistoryFixture {
  category: HistoryCategory;
  title: string;
  details: string | null;
  severity: Severity | null;
}

export const PENICILLIN: HistoryFixture = {
  category: "allergy",
  title: "Penicillin",
  details: "Facial swelling and wheeze within 30 minutes of amoxicillin",
  severity: "severe",
};

export const HISTORY_POOL: HistoryFixture[] = [
  { category: "chronic_condition", title: "Type 2 diabetes mellitus", details: "On metformin; HbA1c 7.4% last quarter", severity: "moderate" },
  { category: "chronic_condition", title: "Essential hypertension", details: "Usually 140/90 on amlodipine", severity: "moderate" },
  { category: "chronic_condition", title: "Bronchial asthma", details: "Uses salbutamol inhaler 2–3 times a week", severity: "mild" },
  { category: "chronic_condition", title: "Hypothyroidism", details: "On levothyroxine 50 mcg", severity: "mild" },
  { category: "allergy", title: "Sulfonamides", details: "Rash", severity: "moderate" },
  { category: "allergy", title: "Shellfish", details: "Itching and hives", severity: "mild" },
  { category: "past_surgery", title: "Appendicectomy", details: "Open appendicectomy, uneventful", severity: null },
  { category: "past_surgery", title: "Caesarean section", details: "Lower segment, no complications", severity: null },
  { category: "family_history", title: "Father: ischaemic heart disease", details: "Myocardial infarction at 58", severity: null },
  { category: "current_medication", title: "Amlodipine 5 mg once daily", details: null, severity: null },
  { category: "immunization", title: "COVID-19 vaccine, 3 doses", details: "Last dose 2022", severity: null },
  { category: "immunization", title: "Hepatitis B vaccine, complete course", details: null, severity: null },
];

/* ---------------------------------------------------------- medicines */

export interface MedicineFixture {
  name: string;
  generic: string;
  form: MedicineForm;
  strength: string;
  price: string | null;
  reorder: number;
  maker: string;
  /** Stock plan: [quantity on hand, days until expiry][] per batch. */
  batches: [number, number][];
  active?: boolean;
  /** Sold over the counter without a prescription (guide 3.10). */
  otc?: boolean;
  /** Two medicines of one class count as the same drug in the safety checks. */
  drugClass?: string;
}

export const MEDICINES: MedicineFixture[] = [
  { name: "Paracetamol", generic: "Paracetamol", form: "tablet", strength: "500 mg", price: "1.50", reorder: 500, maker: "Sample Pharma Ltd", batches: [[1200, 420], [800, 60]] , otc: true },
  { name: "Paracetamol", generic: "Paracetamol", form: "syrup", strength: "120 mg/5 ml", price: "45.00", reorder: 40, maker: "Sample Pharma Ltd", batches: [[85, 300]] , otc: true },
  { name: "Amoxicillin", generic: "Amoxicillin", form: "capsule", strength: "500 mg", price: "8.00", reorder: 200, maker: "Demo Labs", batches: [[350, 200], [60, -10]] , drugClass: "Penicillin" },
  { name: "Azithromycin", generic: "Azithromycin", form: "tablet", strength: "500 mg", price: "35.00", reorder: 60, maker: "Demo Labs", batches: [[45, 150]] , drugClass: "Macrolide" },
  { name: "Cefixime", generic: "Cefixime", form: "capsule", strength: "200 mg", price: "30.00", reorder: 60, maker: "Demo Labs", batches: [[140, 380]] , drugClass: "Cephalosporin" },
  { name: "Ciprofloxacin", generic: "Ciprofloxacin", form: "tablet", strength: "500 mg", price: "14.00", reorder: 100, maker: "Example Healthcare", batches: [[240, 75], [100, 500]] , drugClass: "Fluoroquinolone" },
  { name: "Metronidazole", generic: "Metronidazole", form: "tablet", strength: "400 mg", price: "2.50", reorder: 200, maker: "Example Healthcare", batches: [[600, 260]] },
  { name: "Omeprazole", generic: "Omeprazole", form: "capsule", strength: "20 mg", price: "6.00", reorder: 300, maker: "Sample Pharma Ltd", batches: [[900, 330], [150, 25]] , otc: true, drugClass: "Proton pump inhibitor" },
  { name: "Esomeprazole", generic: "Esomeprazole", form: "tablet", strength: "40 mg", price: "10.00", reorder: 150, maker: "Sample Pharma Ltd", batches: [[420, 400]] , drugClass: "Proton pump inhibitor" },
  { name: "Antacid", generic: "Aluminium hydroxide + Magnesium hydroxide", form: "suspension", strength: "200 ml", price: "85.00", reorder: 30, maker: "Example Healthcare", batches: [[48, 210]] , otc: true },
  { name: "Metformin", generic: "Metformin hydrochloride", form: "tablet", strength: "500 mg", price: "4.00", reorder: 400, maker: "Demo Labs", batches: [[1500, 540]] , drugClass: "Biguanide" },
  { name: "Gliclazide", generic: "Gliclazide", form: "tablet", strength: "80 mg", price: "7.00", reorder: 150, maker: "Demo Labs", batches: [[310, 300]] , drugClass: "Sulfonylurea" },
  { name: "Insulin (soluble)", generic: "Human insulin", form: "injection", strength: "100 IU/ml, 10 ml", price: "520.00", reorder: 10, maker: "Example Biotech", batches: [[6, 120]] },
  { name: "Amlodipine", generic: "Amlodipine", form: "tablet", strength: "5 mg", price: "5.00", reorder: 300, maker: "Sample Pharma Ltd", batches: [[700, 450]] , drugClass: "Calcium channel blocker" },
  { name: "Losartan", generic: "Losartan potassium", form: "tablet", strength: "50 mg", price: "8.00", reorder: 200, maker: "Sample Pharma Ltd", batches: [[520, 365]] },
  { name: "Atorvastatin", generic: "Atorvastatin", form: "tablet", strength: "10 mg", price: "9.00", reorder: 200, maker: "Demo Labs", batches: [[380, 600]] },
  { name: "Aspirin", generic: "Acetylsalicylic acid", form: "tablet", strength: "75 mg", price: "1.00", reorder: 300, maker: "Example Healthcare", batches: [[1000, 700], [200, -40]] },
  { name: "Clopidogrel", generic: "Clopidogrel", form: "tablet", strength: "75 mg", price: "12.00", reorder: 150, maker: "Demo Labs", batches: [[90, 280]] },
  { name: "Salbutamol", generic: "Salbutamol", form: "inhaler", strength: "100 mcg/dose", price: "250.00", reorder: 20, maker: "Example Respiratory", batches: [[34, 500]] },
  { name: "Montelukast", generic: "Montelukast sodium", form: "tablet", strength: "10 mg", price: null, reorder: 100, maker: "Example Respiratory", batches: [[200, 400]] },
  { name: "Cetirizine", generic: "Cetirizine hydrochloride", form: "tablet", strength: "10 mg", price: "2.00", reorder: 200, maker: "Sample Pharma Ltd", batches: [[650, 320]] , otc: true },
  { name: "Fexofenadine", generic: "Fexofenadine", form: "tablet", strength: "120 mg", price: "8.00", reorder: 100, maker: "Sample Pharma Ltd", batches: [[220, 45]] },
  { name: "ORS", generic: "Oral rehydration salts", form: "powder", strength: "1 sachet (500 ml)", price: "6.00", reorder: 300, maker: "Example Healthcare", batches: [[120, 600]] },
  { name: "Zinc", generic: "Zinc sulphate", form: "syrup", strength: "10 mg/5 ml", price: "40.00", reorder: 30, maker: "Example Healthcare", batches: [[55, 180]] , otc: true },
  { name: "Ibuprofen", generic: "Ibuprofen", form: "tablet", strength: "400 mg", price: "3.00", reorder: 300, maker: "Demo Labs", batches: [[480, 390]] },
  { name: "Diclofenac gel", generic: "Diclofenac diethylamine", form: "cream", strength: "1%, 30 g", price: "90.00", reorder: 25, maker: "Demo Labs", batches: [[40, 230]] },
  { name: "Calcium + Vitamin D3", generic: "Calcium carbonate + Cholecalciferol", form: "tablet", strength: "500 mg + 200 IU", price: "6.00", reorder: 200, maker: "Example Healthcare", batches: [[600, 520]] },
  { name: "Vitamin D3", generic: "Cholecalciferol", form: "capsule", strength: "40000 IU", price: null, reorder: 50, maker: "Example Healthcare", batches: [] , otc: true },
  { name: "Ceftriaxone", generic: "Ceftriaxone", form: "injection", strength: "1 g vial", price: "190.00", reorder: 40, maker: "Example Biotech", batches: [[18, 85]] },
  { name: "Normal saline", generic: "Sodium chloride 0.9%", form: "infusion", strength: "500 ml", price: "95.00", reorder: 60, maker: "Example Biotech", batches: [[150, 700]] },
  { name: "Chloramphenicol eye drops", generic: "Chloramphenicol", form: "drops", strength: "0.5%, 10 ml", price: "55.00", reorder: 20, maker: "Example Healthcare", batches: [[24, 15]] },
  { name: "Ranitidine", generic: "Ranitidine", form: "tablet", strength: "150 mg", price: "2.00", reorder: 0, maker: "Example Healthcare", batches: [], active: false },
];

/* ----------------------------------------------------------- services */

export interface ServiceFixture {
  code: string;
  name: string;
  category: ServiceCategory;
  price: string;
  department: string | null;
  description: string | null;
  active?: boolean;
}

export const SERVICES: ServiceFixture[] = [
  { code: "LAB-CBC", name: "Complete blood count (CBC)", category: "laboratory", price: "400.00", department: null, description: "Haemoglobin, WBC, platelets, ESR" },
  { code: "LAB-FBS", name: "Fasting blood sugar", category: "laboratory", price: "150.00", department: null, description: null },
  { code: "LAB-HBA1C", name: "HbA1c", category: "laboratory", price: "900.00", department: null, description: null },
  { code: "LAB-LIPID", name: "Lipid profile", category: "laboratory", price: "1100.00", department: null, description: "Total cholesterol, HDL, LDL, triglycerides" },
  { code: "LAB-CREAT", name: "Serum creatinine", category: "laboratory", price: "350.00", department: null, description: null },
  { code: "LAB-URINE", name: "Urine routine examination", category: "laboratory", price: "250.00", department: null, description: null },
  { code: "LAB-DENGUE", name: "Dengue NS1 antigen", category: "laboratory", price: "500.00", department: null, description: null },
  { code: "IMG-XR-CHEST", name: "X-ray chest PA view", category: "imaging", price: "600.00", department: null, description: null },
  { code: "IMG-XR-KNEE", name: "X-ray knee AP/lateral", category: "imaging", price: "700.00", department: "ORTH", description: null },
  { code: "IMG-USG-ABD", name: "Ultrasound whole abdomen", category: "imaging", price: "1800.00", department: null, description: null },
  { code: "CARD-ECG", name: "ECG (12-lead)", category: "procedure", price: "350.00", department: "CARD", description: null },
  { code: "CARD-ECHO", name: "Echocardiography", category: "imaging", price: "2500.00", department: "CARD", description: null },
  { code: "PROC-DRESS", name: "Wound dressing", category: "procedure", price: "300.00", department: "EMR", description: "Simple dressing, per session" },
  { code: "PROC-NEB", name: "Nebulisation", category: "procedure", price: "200.00", department: "EMR", description: null },
  { code: "PROC-PLASTER", name: "Plaster cast (below knee)", category: "procedure", price: "1500.00", department: "ORTH", description: null },
  { code: "PROC-INJ", name: "Injection administration", category: "procedure", price: "100.00", department: null, description: null },
  { code: "BED-GEN", name: "General ward bed (per day)", category: "bed", price: "1200.00", department: null, description: null },
  { code: "BED-CAB", name: "Cabin (per day)", category: "bed", price: "3500.00", department: null, description: null },
  { code: "OTH-CARD", name: "Patient card replacement", category: "other", price: "50.00", department: null, description: null },
  { code: "OTH-CERT", name: "Medical certificate", category: "other", price: "200.00", department: null, description: null, active: false },
];

/* ------------------------------------------------ clinical templates */

export interface RxFixture {
  medicine: string;
  strength: string;
  dose: string;
  route: Route;
  frequency: string;
  days: number | null;
  quantity: number;
  instructions: string | null;
}

export interface VisitTemplate {
  reason: string;
  departments: string[];
  chief_complaint: string;
  symptoms: string;
  examination: string;
  assessment_plan: string;
  diagnoses: { kind: DiagnosisKind; description: string; icd10_code: string | null }[];
  follow_up_days: number | null;
  follow_up_instructions: string | null;
  tests: string[];
  rx: RxFixture[];
}

export const VISITS: VisitTemplate[] = [
  {
    reason: "Fever for three days",
    departments: ["MED", "EMR"],
    chief_complaint: "Fever for three days",
    symptoms: "Intermittent fever up to 102°F with body aches and headache; no rash or bleeding",
    examination: "Temp 101.2°F, pulse 96/min, BP 110/70. Throat mildly congested; chest clear",
    assessment_plan: "Likely viral fever. CBC and dengue NS1. Paracetamol, oral fluids. Return if bleeding or abdominal pain",
    diagnoses: [{ kind: "provisional", description: "Acute febrile illness", icd10_code: "R50.9" }],
    follow_up_days: 3,
    follow_up_instructions: "Bring the blood reports",
    tests: ["LAB-CBC", "LAB-DENGUE"],
    rx: [{ medicine: "Paracetamol", strength: "500 mg", dose: "2 tablets", route: "oral", frequency: "1+1+1", days: 3, quantity: 18, instructions: "After meals; not more than 8 tablets a day" }],
  },
  {
    reason: "Diabetes follow-up",
    departments: ["MED"],
    chief_complaint: "Routine diabetes review",
    symptoms: "No hypoglycaemic episodes; occasional tingling in feet",
    examination: "BMI 27.1, BP 132/84, foot pulses present, monofilament sensation intact",
    assessment_plan: "Fair control. Continue metformin, add gliclazide. HbA1c and lipid profile",
    diagnoses: [
      { kind: "primary", description: "Type 2 diabetes mellitus without complications", icd10_code: "E11.9" },
      { kind: "secondary", description: "Overweight", icd10_code: "E66.3" },
    ],
    follow_up_days: 30,
    follow_up_instructions: "Fasting sugar diary; diet and walking 30 minutes a day",
    tests: ["LAB-HBA1C", "LAB-LIPID"],
    rx: [
      { medicine: "Metformin", strength: "500 mg", dose: "1 tablet", route: "oral", frequency: "1+0+1", days: 30, quantity: 60, instructions: "With meals" },
      { medicine: "Gliclazide", strength: "80 mg", dose: "1 tablet", route: "oral", frequency: "1+0+0", days: 30, quantity: 30, instructions: "Before breakfast" },
    ],
  },
  {
    reason: "High blood pressure check",
    departments: ["MED", "CARD"],
    chief_complaint: "Headache and raised BP readings at home",
    symptoms: "Morning headaches for two weeks; home BP around 150/95",
    examination: "BP 152/96 (both arms), pulse 82 regular, heart sounds normal",
    assessment_plan: "Stage 1 hypertension. Start amlodipine, salt restriction. ECG and creatinine",
    diagnoses: [{ kind: "primary", description: "Essential (primary) hypertension", icd10_code: "I10" }],
    follow_up_days: 14,
    follow_up_instructions: "Keep a BP log twice daily",
    tests: ["CARD-ECG", "LAB-CREAT"],
    rx: [{ medicine: "Amlodipine", strength: "5 mg", dose: "1 tablet", route: "oral", frequency: "0+0+1", days: 30, quantity: 30, instructions: null }],
  },
  {
    reason: "Cough and cold",
    departments: ["MED", "PAED", "EMR"],
    chief_complaint: "Cough and runny nose for five days",
    symptoms: "Dry cough, sore throat, mild fever on day one",
    examination: "Temp 99.4°F, pharynx congested, chest clear, SpO2 98%",
    assessment_plan: "Upper respiratory infection. Symptomatic care; antibiotics not needed",
    diagnoses: [{ kind: "primary", description: "Acute upper respiratory infection", icd10_code: "J06.9" }],
    follow_up_days: null,
    follow_up_instructions: "Return if breathless or fever beyond three days",
    tests: [],
    rx: [
      { medicine: "Cetirizine", strength: "10 mg", dose: "1 tablet", route: "oral", frequency: "0+0+1", days: 5, quantity: 5, instructions: "May cause drowsiness" },
      { medicine: "Paracetamol", strength: "500 mg", dose: "1 tablet", route: "oral", frequency: "1+1+1", days: 3, quantity: 9, instructions: "If fever" },
    ],
  },
  {
    reason: "Upper abdominal pain",
    departments: ["MED", "EMR"],
    chief_complaint: "Burning upper abdominal pain after meals",
    symptoms: "Epigastric burning, worse at night, for one month; no vomiting or black stools",
    examination: "Mild epigastric tenderness, no guarding",
    assessment_plan: "Dyspepsia/gastritis. PPI for four weeks, avoid NSAIDs and late meals",
    diagnoses: [{ kind: "primary", description: "Gastritis, unspecified", icd10_code: "K29.7" }],
    follow_up_days: 28,
    follow_up_instructions: null,
    tests: [],
    rx: [
      { medicine: "Omeprazole", strength: "20 mg", dose: "1 capsule", route: "oral", frequency: "1+0+1", days: 28, quantity: 56, instructions: "30 minutes before meals" },
      { medicine: "Antacid", strength: "200 ml", dose: "2 teaspoons", route: "oral", frequency: "1+1+1", days: 10, quantity: 1, instructions: "After meals" },
    ],
  },
  {
    reason: "Chest pain on exertion",
    departments: ["CARD"],
    chief_complaint: "Chest tightness when climbing stairs",
    symptoms: "Central chest tightness on exertion for three weeks, relieved by rest",
    examination: "BP 138/88, pulse 78 regular, no murmurs, chest clear",
    assessment_plan: "Suspected stable angina. ECG, echo, lipid profile. Start aspirin and statin",
    diagnoses: [{ kind: "provisional", description: "Angina pectoris, unspecified", icd10_code: "I20.9" }],
    follow_up_days: 7,
    follow_up_instructions: "Go to the emergency department if pain lasts more than 15 minutes at rest",
    tests: ["CARD-ECG", "CARD-ECHO", "LAB-LIPID"],
    rx: [
      { medicine: "Aspirin", strength: "75 mg", dose: "1 tablet", route: "oral", frequency: "0+1+0", days: 30, quantity: 30, instructions: "After lunch" },
      { medicine: "Atorvastatin", strength: "10 mg", dose: "1 tablet", route: "oral", frequency: "0+0+1", days: 30, quantity: 30, instructions: null },
    ],
  },
  {
    reason: "Palpitations",
    departments: ["CARD"],
    chief_complaint: "Episodes of fast heartbeat",
    symptoms: "Sudden palpitations lasting minutes, twice this week; no fainting",
    examination: "Pulse 88 regular, BP 124/80, normal heart sounds",
    assessment_plan: "ECG today; Holter if recurrent. Reduce tea and coffee",
    diagnoses: [{ kind: "provisional", description: "Palpitations", icd10_code: "R00.2" }],
    follow_up_days: 14,
    follow_up_instructions: null,
    tests: ["CARD-ECG"],
    rx: [],
  },
  {
    reason: "Loose motions",
    departments: ["PAED", "EMR"],
    chief_complaint: "Watery stools since yesterday",
    symptoms: "Six watery stools, two vomits, drinking well",
    examination: "Alert, some dehydration: eyes slightly sunken, skin pinch returns slowly",
    assessment_plan: "Acute gastroenteritis with some dehydration. ORS and zinc; feed as usual",
    diagnoses: [{ kind: "primary", description: "Infectious gastroenteritis and colitis, unspecified", icd10_code: "A09" }],
    follow_up_days: 2,
    follow_up_instructions: "Come back at once if the child can't drink or has blood in stools",
    tests: [],
    rx: [
      { medicine: "ORS", strength: "1 sachet (500 ml)", dose: "1 sachet in 500 ml water", route: "oral", frequency: "After each loose stool", days: 3, quantity: 10, instructions: "Small frequent sips" },
      { medicine: "Zinc", strength: "10 mg/5 ml", dose: "10 ml", route: "oral", frequency: "1+0+0", days: 10, quantity: 1, instructions: null },
    ],
  },
  {
    reason: "Wheezing",
    departments: ["PAED", "MED", "EMR"],
    chief_complaint: "Wheeze and breathlessness at night",
    symptoms: "Night cough and wheeze for a week, after a cold",
    examination: "RR 24/min, bilateral rhonchi, SpO2 96%",
    assessment_plan: "Asthma exacerbation, mild. Nebulised salbutamol given; inhaler technique taught",
    diagnoses: [{ kind: "primary", description: "Asthma, unspecified", icd10_code: "J45.909" }],
    follow_up_days: 14,
    follow_up_instructions: "Use spacer; return if speaking in short sentences",
    tests: [],
    rx: [{ medicine: "Salbutamol", strength: "100 mcg/dose", dose: "2 puffs", route: "inhaled", frequency: "When needed, up to 4 times a day", days: null, quantity: 1, instructions: "With spacer" }],
  },
  {
    reason: "Knee pain",
    departments: ["ORTH"],
    chief_complaint: "Right knee pain on walking",
    symptoms: "Gradual right knee pain for six months, morning stiffness under 30 minutes",
    examination: "Crepitus over right knee, mild effusion, range 0–110°",
    assessment_plan: "Osteoarthritis of the right knee. X-ray, quadriceps exercises, topical NSAID",
    diagnoses: [{ kind: "primary", description: "Primary osteoarthritis, right knee", icd10_code: "M17.11" }],
    follow_up_days: 30,
    follow_up_instructions: "Physiotherapy referral",
    tests: ["IMG-XR-KNEE"],
    rx: [
      { medicine: "Diclofenac gel", strength: "1%, 30 g", dose: "Thin layer", route: "topical", frequency: "1+1+1", days: 14, quantity: 1, instructions: "Rub gently over the knee" },
      { medicine: "Calcium + Vitamin D3", strength: "500 mg + 200 IU", dose: "1 tablet", route: "oral", frequency: "0+1+0", days: 30, quantity: 30, instructions: null },
    ],
  },
  {
    reason: "Low back pain",
    departments: ["ORTH", "MED"],
    chief_complaint: "Low back pain for two weeks",
    symptoms: "Pain after lifting, no leg weakness or numbness, bladder normal",
    examination: "Paraspinal tenderness L4–L5, straight leg raise negative",
    assessment_plan: "Mechanical low back pain. Analgesia, keep active, posture advice",
    diagnoses: [{ kind: "primary", description: "Low back pain", icd10_code: "M54.5" }],
    follow_up_days: 14,
    follow_up_instructions: null,
    tests: [],
    rx: [
      { medicine: "Ibuprofen", strength: "400 mg", dose: "1 tablet", route: "oral", frequency: "1+0+1", days: 5, quantity: 10, instructions: "After meals" },
      { medicine: "Omeprazole", strength: "20 mg", dose: "1 capsule", route: "oral", frequency: "1+0+0", days: 5, quantity: 5, instructions: "Before breakfast" },
    ],
  },
  {
    reason: "Twisted ankle",
    departments: ["ORTH", "EMR"],
    chief_complaint: "Left ankle injury while playing football",
    symptoms: "Swelling and pain over the outer ankle, able to bear weight with pain",
    examination: "Tender over the anterior talofibular ligament, no bony tenderness",
    assessment_plan: "Ankle sprain. Rest, ice, compression, elevation; analgesia",
    diagnoses: [{ kind: "primary", description: "Sprain of ankle", icd10_code: "S93.40" }],
    follow_up_days: 10,
    follow_up_instructions: null,
    tests: [],
    rx: [{ medicine: "Paracetamol", strength: "500 mg", dose: "2 tablets", route: "oral", frequency: "1+1+1", days: 3, quantity: 18, instructions: null }],
  },
  {
    reason: "Cut on the hand",
    departments: ["EMR"],
    chief_complaint: "Cut on the left palm from a kitchen knife",
    symptoms: "Bleeding controlled with pressure; tetanus status unknown",
    examination: "3 cm superficial laceration, tendons and sensation intact",
    assessment_plan: "Wound cleaned and dressed; tetanus toxoid given. Dressing in two days",
    diagnoses: [{ kind: "primary", description: "Open wound of wrist and hand", icd10_code: "S61.9" }],
    follow_up_days: 2,
    follow_up_instructions: "Dressing change",
    tests: [],
    rx: [{ medicine: "Cefixime", strength: "200 mg", dose: "1 capsule", route: "oral", frequency: "1+0+1", days: 5, quantity: 10, instructions: null }],
  },
  {
    reason: "Child immunisation and growth check",
    departments: ["PAED"],
    chief_complaint: "Growth check",
    symptoms: "No complaints; feeding well",
    examination: "Weight and height on the 50th centile, development appropriate",
    assessment_plan: "Healthy child. Vaccines up to date",
    diagnoses: [{ kind: "primary", description: "Routine child health examination", icd10_code: "Z00.1" }],
    follow_up_days: null,
    follow_up_instructions: null,
    tests: [],
    rx: [],
  },
  {
    reason: "Itchy rash",
    departments: ["MED"],
    chief_complaint: "Itchy rash on arms for a week",
    symptoms: "Raised itchy wheals, worse in the evening; no new foods remembered",
    examination: "Scattered urticarial wheals on forearms, no angioedema",
    assessment_plan: "Acute urticaria. Non-sedating antihistamine",
    diagnoses: [{ kind: "primary", description: "Urticaria, unspecified", icd10_code: "L50.9" }],
    follow_up_days: null,
    follow_up_instructions: "Return at once if lips or tongue swell",
    tests: [],
    rx: [{ medicine: "Fexofenadine", strength: "120 mg", dose: "1 tablet", route: "oral", frequency: "1+0+0", days: 10, quantity: 10, instructions: null }],
  },
];

/* ----------------------------------------------------------- laboratory */

export interface LabParameterFixture {
  name: string;
  unit?: string;
  kind?: ParameterKind;
  low?: number;
  high?: number;
  text?: string;
  ranges?: Partial<LabRange>[];
}

export interface LabTestFixture {
  code: string;
  name: string;
  sample: SampleType;
  /** The laboratory service it is billed at (SERVICES code). */
  service: string;
  parameters: LabParameterFixture[];
}

export const LAB_TESTS: LabTestFixture[] = [
  {
    code: "CBC",
    name: "Complete blood count",
    sample: "blood",
    service: "LAB-CBC",
    parameters: [
      {
        name: "Haemoglobin",
        unit: "g/dL",
        low: 12,
        high: 17,
        ranges: [
          { age_unit: "days", age_from: 0, age_to: 30, reference_low: 14, reference_high: 24 },
          { age_unit: "years", age_from: 0, age_to: 12, reference_low: 11, reference_high: 14.5 },
          { sex: "male", age_unit: "years", age_from: 12, reference_low: 13, reference_high: 17 },
          { sex: "female", age_unit: "years", age_from: 12, reference_low: 12, reference_high: 15 },
        ],
      },
      { name: "WBC count", unit: "x10^9/L", low: 4, high: 11 },
      { name: "Platelets", unit: "x10^9/L", low: 150, high: 450 },
      {
        name: "ESR",
        unit: "mm/hr",
        high: 15,
        ranges: [
          { sex: "male", age_unit: "years", age_from: 0, reference_high: 15 },
          { sex: "female", age_unit: "years", age_from: 0, reference_high: 20 },
        ],
      },
      { name: "Blood film", kind: "text", text: "Normocytic normochromic" },
    ],
  },
  {
    code: "FBS",
    name: "Fasting blood sugar",
    sample: "blood",
    service: "LAB-FBS",
    parameters: [{ name: "Glucose (fasting)", unit: "mmol/L", low: 3.9, high: 6.0 }],
  },
  {
    code: "HBA1C",
    name: "HbA1c",
    sample: "blood",
    service: "LAB-HBA1C",
    parameters: [{ name: "HbA1c", unit: "%", low: 4.0, high: 5.6 }],
  },
  {
    code: "LIPID",
    name: "Lipid profile",
    sample: "blood",
    service: "LAB-LIPID",
    parameters: [
      { name: "Total cholesterol", unit: "mmol/L", high: 5.2 },
      { name: "HDL cholesterol", unit: "mmol/L", low: 1.0 },
      { name: "LDL cholesterol", unit: "mmol/L", high: 3.4 },
      { name: "Triglycerides", unit: "mmol/L", high: 1.7 },
    ],
  },
  {
    code: "CREAT",
    name: "Serum creatinine",
    sample: "blood",
    service: "LAB-CREAT",
    parameters: [
      {
        name: "Creatinine",
        unit: "µmol/L",
        low: 44,
        high: 106,
        ranges: [
          { sex: "male", age_unit: "years", age_from: 18, reference_low: 62, reference_high: 106 },
          { sex: "female", age_unit: "years", age_from: 18, reference_low: 44, reference_high: 80 },
        ],
      },
    ],
  },
  {
    code: "URINE-RE",
    name: "Urine routine examination",
    sample: "urine",
    service: "LAB-URINE",
    parameters: [
      { name: "Colour", kind: "text", text: "Pale yellow" },
      { name: "Appearance", kind: "text", text: "Clear" },
      { name: "Protein", kind: "text", text: "Nil" },
      { name: "Sugar", kind: "text", text: "Nil" },
      { name: "Pus cells", unit: "/HPF", low: 0, high: 5 },
      { name: "RBC", unit: "/HPF", low: 0, high: 2 },
    ],
  },
  {
    code: "NS1",
    name: "Dengue NS1 antigen",
    sample: "blood",
    service: "LAB-DENGUE",
    parameters: [{ name: "NS1 antigen", kind: "text", text: "Negative" }],
  },
];
