/**
 * Builds the demo hospital relative to the current hospital day (Asia/Dhaka), so "today"
 * always has a queue, consultations, invoices and stock alerts:
 * - 30 days of history (visits, consultations, prescriptions, invoices, dispensing);
 * - today: every appointment status, one patient with each doctor at most, queue numbers
 *   in arrival order (the demo doctor's queue is the fullest);
 * - two weeks of upcoming bookings; one doctor on leave next week.
 *
 * Randomness is seeded, so account, staff and patient ids are the same on every load.
 */
import type {
  AgeStep,
  BodySide,
  AppointmentKind,
  ConsultationContent,
  ConsultationVersion,
  CreditKind,
  Route,
  WardDoseStatus,
  FluidKind,
  HistoryVersion,
  PaymentMethod,
  PurchaseOrderStatus,
  PersonRef,
  Uuid,
} from "@/api/types";
import {
  addEvent,
  addMovement,
  audit,
  bedDays,
  byId,
  claimFigures,
  createInvoice,
  diagnosisLine,
  dispense,
  doctorShares,
  sellOverTheCounter,
  supplyWard,
  invoiceFigures,
  labValueOf,
  leaveOn,
  nextNumber,
  nextQueueNumber,
  personRef,
  policyShare,
  recordPayment,
  recordRefund,
  scheduleSlots,
  type NewLine,
  type RawSlot,
} from "./domain";
import {
  AREAS,
  DEPARTMENTS,
  DOCTORS,
  EXTRA_ACCOUNTS,
  FEMALE_FIRST,
  HISTORY_POOL,
  LAB_TESTS,
  LAST,
  MALE_FIRST,
  MEDICINES,
  OTHER_STAFF,
  PENICILLIN,
  PERMISSIONS,
  RELATIONSHIPS,
  ROLES,
  SERVICES,
  SPECIALIZATIONS,
  VISITS,
  type DoctorFixture,
  type HistoryFixture,
  type VisitTemplate,
} from "./fixtures";
import { config } from "@/config";
import { cents, money } from "./lib/money";
import { seededRandom, uuid } from "./lib/random";
import { addDays, ageOn, at, dayOf, daysBetween, iso, today, weekdayOf } from "./lib/time";
import {
  db,
  emptyStore,
  replaceStore,
  type AdmissionRow,
  type BedRow,
  type WardRow,
  type AppointmentRow,
  type BatchRow,
  type CashShiftRow,
  type MedicineReturnRow,
  type DeliveryRow,
  type ClaimRow,
  type DoctorPayoutRow,
  type PayerPaymentRow,
  type PayerRow,
  type PolicyRow,
  type PurchaseOrderRow,
  type ReferralRow,
  type VitalSignsRow,
  type SmsRow,
  type ImmunizationRow,
  type ConsentRow,
  type BirthRecordRow,
  type AttachmentRow,
  type VaccinationScheduleRow,
  type PrescriptionItemRow,
  type CertificateRow,
  type ReferralLetterRow,
  type SupplierInvoiceRow,
  type SupplierPaymentRow,
  type SupplierReturnRow,
  type ConsultationRow,
  type CreditNoteRow,
  type InvoiceRow,
  type MedicationOrderRow,
  type MedicineRow,
  type ImagingExamRow,
  type ImagingOrderRow,
  type LabOrderRow,
  type PatientRow,
  type PrescriptionRow,
  type StaffRow,
  type UserRow,
} from "./store";

export const DEMO_PASSWORD = "demo-password";
/** auditor@'s two-factor key: add it to an authenticator app, or `__mockApi.totp("auditor@demo.test")`. */
export const DEMO_TOTP_SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
/** auditor@'s recovery codes, abcde-aaaaa to uvwxy-bbbbb; each works once until `__mockApi.reset()`. */
export const DEMO_RECOVERY_CODES = "abcde fghij klmno pqrst uvwxy".split(" ").flatMap((a) => [`${a}-aaaaa`, `${a}-bbbbb`]);

const MIN = 60_000;
const HOUR = 60 * MIN;
const HISTORY_DAYS = 30;
const UPCOMING_DAYS = 14;

export function seed() {
  const store = emptyStore();
  store.seededFor = today();
  replaceStore(store);

  const rng = seededRandom(20_301);
  const T = db.seededFor;
  const NOW = Date.now();
  const wdT = weekdayOf(T);
  const recentFrom = at(addDays(T, -2), "00:00");

  /** An instant no later than `minutesAgo` before now (keeps today's events in the past). */
  const past = (natural: number, minutesAgo = 1) => Math.min(natural, NOW - minutesAgo * MIN);

  const log = (
    atMs: number,
    actor: PersonRef | null,
    action: string,
    resource_type: string | null,
    resource_id: string | null,
    patient_id: Uuid | null = null,
    details: Record<string, unknown> | null = null,
  ) => {
    if (atMs >= recentFrom && atMs <= NOW) audit({ at: atMs, actor, action, resource_type, resource_id, patient_id, details });
  };

  /* ---------------------------------------------- permissions, roles */

  db.permissions = PERMISSIONS.map((p) => ({ ...p }));
  const roleId: Record<string, Uuid> = {};
  for (const r of ROLES) {
    const id = rng.uuid();
    roleId[r.name] = id;
    db.roles.push({ id, name: r.name, description: r.description, is_system: r.is_system, permissions: [...r.permissions] });
  }

  /* ------------------------------------------------------- structure */

  const deptId: Record<string, Uuid> = {};
  for (const d of DEPARTMENTS) {
    const id = rng.uuid();
    deptId[d.code] = id;
    db.departments.push({
      id,
      name: d.name,
      code: d.code,
      description: d.description,
      location: d.location,
      phone: d.phone,
      head_staff_id: null,
      is_active: d.active,
    });
  }
  const deptCode = (id: Uuid) => db.departments.find((d) => d.id === id)?.code ?? "";

  const specId: Record<string, Uuid> = {};
  for (const s of SPECIALIZATIONS) {
    const id = rng.uuid();
    specId[s.name] = id;
    db.specializations.push({ id, name: s.name, description: s.description, is_active: s.active });
  }

  /* -------------------------------------------------------- accounts */

  const userByEmail: Record<string, UserRow> = {};
  let accountSeq = 0;
  const addUser = (email: string, name: string, role: string | null, active = true, verified = true): UserRow => {
    const u: UserRow = {
      id: rng.uuid(),
      email,
      full_name: name,
      // A pending invitation has no password until the invitation is accepted.
      password: verified ? DEMO_PASSWORD : "",
      role_ids: role ? [roleId[role]] : [],
      is_active: active,
      email_verified: verified,
      two_factor_enabled: false,
      created_at: iso(at(addDays(T, -420 + accountSeq++ * 11), "10:30")),
    };
    db.users.push(u);
    userByEmail[email] = u;
    return u;
  };

  addUser(EXTRA_ACCOUNTS[0].email, EXTRA_ACCOUNTS[0].name, EXTRA_ACCOUNTS[0].role);

  /* ----------------------------------------------------------- staff */

  const addStaff = (row: Omit<StaffRow, "id" | "employee_number" | "created_at" | "updated_at">): StaffRow => {
    // Records predate the demo: created on the hire date, unchanged since.
    const since = `${row.hire_date ?? addDays(T, -365)}T09:00:00+06:00`;
    const s: StaffRow = { id: rng.uuid(), employee_number: nextNumber("employee"), ...row, created_at: since, updated_at: since };
    db.staff.push(s);
    return s;
  };

  const doctors: { fx: DoctorFixture; row: StaffRow; user: UserRow | null }[] = [];
  for (const fx of DOCTORS) {
    const user = fx.email ? addUser(fx.email, fx.name, "doctor") : null;
    const row = addStaff({
      full_name: fx.name,
      staff_type: "doctor",
      employment_type: fx.employment,
      designation: fx.designation,
      phone: `+880 1711-0${String(40000 + doctors.length * 137).slice(0, 5)}`,
      email: fx.email,
      department_id: deptId[fx.home],
      hire_date: addDays(T, -rng.int(400, 4000)),
      is_active: fx.active !== false,
      user_id: user?.id ?? null,
      doctor: {
        medical_registration_number: fx.regNo,
        qualifications: fx.qualifications,
        bio: fx.bio,
        specialization_ids: fx.specializations.map((n) => specId[n]),
        department_ids: fx.departments.map((c) => deptId[c]),
      },
    });
    doctors.push({ fx, row, user });
  }

  const staffByName: Record<string, StaffRow> = {};
  for (const fx of OTHER_STAFF) {
    const user = fx.email ? addUser(fx.email, fx.name, fx.role, fx.active !== false) : null;
    staffByName[fx.name] = addStaff({
      full_name: fx.name,
      staff_type: fx.type,
      employment_type: fx.employment,
      designation: fx.designation,
      phone: `+880 1811-0${String(52000 + Object.keys(staffByName).length * 211).slice(0, 5)}`,
      email: fx.email,
      department_id: fx.department ? deptId[fx.department] : null,
      hire_date: addDays(T, -rng.int(200, 2500)),
      is_active: fx.active !== false,
      user_id: user?.id ?? null,
      doctor: null,
    });
  }
  for (const acc of EXTRA_ACCOUNTS.slice(1)) addUser(acc.email, acc.name, acc.role, acc.active, acc.verified);
  // The pending invitation went out two days ago.
  userByEmail["nadia.islam@demo.test"].created_at = iso(at(addDays(T, -2), "11:20"));
  // Two-factor login is on for the auditor (guide 3.1): fixed key and recovery codes, see browser.ts.
  Object.assign(userByEmail["auditor@demo.test"], {
    two_factor_enabled: true,
    two_factor_enabled_at: iso(at(addDays(T, -40), "09:15")),
    totp_secret: DEMO_TOTP_SECRET,
    totp_last_step: null,
    recovery_codes: DEMO_RECOVERY_CODES.slice(),
  } satisfies Partial<UserRow>);

  const heads: Record<string, string> = {
    MED: "Dr Farhana Rahman",
    CARD: "Dr Kamrul Hasan",
    PAED: "Dr Nusrat Jahan",
    EMR: "Dr Tanvir Ahmed",
    ORTH: "Dr Shahida Akter",
  };
  for (const d of db.departments) {
    const head = doctors.find((x) => x.fx.name === heads[d.code]);
    d.head_staff_id = head?.row.id ?? null;
  }

  const ref = (email: string) => personRef(userByEmail[email]);
  const FRONT = ref("frontdesk@demo.test");
  const NURSE = ref("nurse@demo.test");
  const PHARM = ref("pharmacist@demo.test");
  const ACCOUNTS = ref("accountant@demo.test");
  const MANAGER = ref("manager@demo.test");
  const ADMIN = ref("admin@demo.test");
  const demo = doctors[0];
  const DEMO_DOC = personRef(demo.user!);

  /* -------------------------------------------------------- schedules */

  for (const { fx, row } of doctors) {
    for (const b of fx.blocks) {
      for (let k = 0; k < 7; k++) {
        if (b.offsets.includes(k)) continue;
        db.schedule.push({
          id: rng.uuid(),
          doctor_id: row.id,
          weekday: ((wdT - 1 + k) % 7) + 1,
          start_time: b.start,
          end_time: b.end,
          slot_minutes: b.slot,
          department_id: deptId[b.department],
        });
      }
    }
  }

  const doctorNamed = (name: string) => doctors.find((d) => d.fx.name === name)!.row;
  db.leaves.push(
    {
      id: rng.uuid(),
      doctor_id: doctorNamed("Dr Mahbubur Rahman").id,
      start_date: addDays(T, 6),
      end_date: addDays(T, 10),
      reason: "Annual leave",
      created_at: iso(at(addDays(T, -12), "12:10")),
      created_by: MANAGER,
    },
    {
      id: rng.uuid(),
      doctor_id: doctorNamed("Dr Kamrul Hasan").id,
      start_date: addDays(T, -21),
      end_date: addDays(T, -19),
      reason: "Cardiology conference",
      created_at: iso(at(addDays(T, -40), "09:40")),
      created_by: MANAGER,
    },
    {
      id: rng.uuid(),
      doctor_id: doctorNamed("Dr Nusrat Jahan").id,
      start_date: addDays(T, 25),
      end_date: addDays(T, 26),
      reason: "Personal",
      created_at: iso(at(addDays(T, -3), "15:00")),
      created_by: MANAGER,
    },
  );

  /* --------------------------------------------------------- patients */

  const usedNames = new Set<string>();
  const childIdx = (i: number) => i % 5 === 3;
  const penicillinIdx = new Set([2, 9, 21, 33, 50]);

  for (let i = 1; i <= 60; i++) {
    const female = i % 2 === 0 ? rng.chance(0.7) : rng.chance(0.3);
    const firsts = female ? FEMALE_FIRST : MALE_FIRST;
    let name = "";
    for (let k = 0; !name || usedNames.has(name); k++) {
      name = `${firsts[(i * 7 + k) % firsts.length]} ${LAST[(i * 3 + k * 5 + (female ? 4 : 0)) % LAST.length]}`;
    }
    usedNames.add(name);

    const child = childIdx(i);
    const age = child ? rng.int(1, 11) : rng.int(19, 78);
    const birthYear = Number(T.slice(0, 4)) - age;
    let dob: string | null = `${birthYear}-${String(rng.int(1, 12)).padStart(2, "0")}-${String(rng.int(1, 28)).padStart(2, "0")}`;
    let estimated = false;
    if (i % 9 === 4) {
      dob = `${birthYear}-01-01`;
      estimated = true;
    }
    if (i === 17 || i === 41) dob = null;

    let created: number;
    if (i <= 44) created = at(addDays(T, -420 + i * 8), "09:00") + rng.int(0, 480) * MIN;
    else if (i <= 56) created = at(addDays(T, -HISTORY_DAYS + Math.floor((i - 45) * 2.5)), "08:30") + rng.int(0, 240) * MIN;
    else created = Math.max(at(T, "00:05"), past(at(T, "09:00") + (i - 57) * 50 * MIN, (61 - i) * 35));

    // Every third number is on the "01711" range, so a phone search finds several.
    const prefix = i % 3 === 0 ? "711" : `${rng.pick(["3", "5", "7", "8", "9"])}${rng.int(10, 99)}`;
    const phone = `+8801${prefix}000${String(100 + i).padStart(3, "0")}`;
    const lastName = name.split(" ")[1];
    const guardian = `${rng.pick(MALE_FIRST)} ${lastName}`;
    const p: PatientRow = {
      id: rng.uuid(),
      patient_number: nextNumber("patient"),
      full_name: name,
      sex: female ? "female" : "male",
      date_of_birth: dob,
      dob_is_estimated: estimated,
      blood_group: rng.chance(0.7) ? rng.pick(["A+", "A-", "B+", "B-", "AB+", "O+", "O+", "B+", "O-"] as const) : null,
      phone,
      email: !child && rng.chance(0.25) ? `${name.toLowerCase().replace(/\s+/g, ".")}${i}@example.com` : null,
      national_id: !child && rng.chance(0.7) ? String(1_990_000_000 + i * 7_919) : null,
      address: `House ${rng.int(1, 120)}, Road ${rng.int(1, 30)}, ${rng.pick(AREAS)}`,
      emergency_contact_name: child ? guardian : rng.chance(0.8) ? `${rng.pick(female ? MALE_FIRST : FEMALE_FIRST)} ${lastName}` : null,
      emergency_contact_relationship: child ? "Father" : rng.pick(RELATIONSHIPS),
      emergency_contact_phone: `+8801${rng.pick(["7", "8", "9"])}${rng.int(10, 99)}000${String(400 + i).padStart(3, "0")}`,
      // A few patients would rather not get texts (guide 3.2).
      sms_reminders: i % 9 !== 4,
      merged_into: null,
      merged_at: null,
      merged_by: null,
      created_at: iso(created),
      updated_at: iso(created),
    };
    if (!p.emergency_contact_name) {
      p.emergency_contact_relationship = null;
      p.emergency_contact_phone = null;
    }
    db.patients.push(p);

    // Medical history.
    const recordedBy = rng.chance(0.5) ? DEMO_DOC : NURSE;
    const histAt = created + 20 * MIN;
    const entries: HistoryFixture[] = [];
    if (penicillinIdx.has(i)) entries.push(PENICILLIN);
    const pool = HISTORY_POOL.filter((h) => (h.title === "Caesarean section" ? female && !child : true)).filter(
      (h) => !child || h.category === "immunization" || h.title === "Bronchial asthma",
    );
    const extra = child ? rng.int(0, 1) : rng.int(0, 3);
    for (let k = 0; k < extra; k++) {
      const h = rng.pick(pool);
      if (!entries.includes(h)) entries.push(h);
    }
    entries.forEach((h, k) => {
      const v1: HistoryVersion = {
        version: 1,
        title: h.title,
        details: h.details,
        severity: h.severity,
        status: "active",
        onset_date: h.category === "chronic_condition" && dob ? addDays(T, -rng.int(300, 3000)) : null,
        recorded_by: recordedBy,
        recorded_at: iso(histAt + k * MIN),
        change_reason: null,
      };
      const entry = { id: rng.uuid(), patient_id: p.id, category: h.category, created_at: v1.recorded_at, versions: [v1] };
      db.history.push(entry);
      if (h.category === "chronic_condition" && rng.chance(0.4)) {
        entry.versions.push({
          ...v1,
          version: 2,
          details: `${h.details ?? ""}; reviewed, plan unchanged`.replace(/^; /, ""),
          recorded_by: DEMO_DOC,
          recorded_at: iso(Math.max(created + 2 * HOUR, at(addDays(T, -rng.int(3, 25)), "11:00"))),
          change_reason: "Updated at review",
        });
      }
    });
    if (i === 12) {
      // A withdrawn mistake and a resolved condition, with their trails.
      const e1: HistoryVersion = {
        version: 1,
        title: "Aspirin",
        details: "Recorded against the wrong patient",
        severity: "moderate",
        status: "active",
        onset_date: null,
        recorded_by: NURSE,
        recorded_at: iso(created + HOUR),
        change_reason: null,
      };
      db.history.push({
        id: rng.uuid(),
        patient_id: p.id,
        category: "allergy",
        created_at: e1.recorded_at,
        versions: [
          e1,
          { ...e1, version: 2, status: "entered_in_error", recorded_at: iso(created + 2 * HOUR), change_reason: "Entered on the wrong chart" },
        ],
      });
      const r1: HistoryVersion = {
        version: 1,
        title: "Pulmonary tuberculosis",
        details: "Six-month DOTS course started",
        severity: "moderate",
        status: "active",
        onset_date: addDays(T, -900),
        recorded_by: DEMO_DOC,
        recorded_at: iso(created + 3 * HOUR),
        change_reason: null,
      };
      db.history.push({
        id: rng.uuid(),
        patient_id: p.id,
        category: "other",
        created_at: r1.recorded_at,
        versions: [r1, { ...r1, version: 2, status: "resolved", details: "Course completed; sputum negative", recorded_at: iso(at(addDays(T, -600), "10:00")), change_reason: "Treatment completed" }],
      });
    }
    log(created, FRONT, "patient.created", "patient", p.id, p.id, { patient_number: p.patient_number });
  }

  const registeredBy = (p: PatientRow, day: string) => p.created_at.slice(0, 10) <= day;
  const adults = db.patients.filter((_, k) => !childIdx(k + 1));
  const children = db.patients.filter((_, k) => childIdx(k + 1));
  const patientNo = (n: number) => db.patients[n - 1];

  /* -------------------------------------------------------- medicines */

  const medKey = (name: string, strength: string | null) => `${name}|${strength ?? ""}`;
  const medId: Record<string, Uuid> = {};
  for (const m of MEDICINES) {
    const id = rng.uuid();
    medId[medKey(m.name, m.strength)] = id;
    db.medicines.push({
      id,
      name: m.name,
      generic_name: m.generic,
      form: m.form,
      strength: m.strength,
      drug_class: m.drugClass ?? null,
      unit_price: m.price,
      reorder_level: m.reorder,
      otc: m.otc === true,
      is_active: m.active !== false,
      created_at: iso(at(addDays(T, -400), "09:00")),
    });
    m.batches.forEach(([qty, expiresIn], k) => {
      // First batches arrived months ago; later ones partly within this month's report.
      const recent = k > 0 && expiresIn > 90;
      const receivedMs = at(addDays(T, recent ? -rng.int(3, 25) : -rng.int(60, 300)), "11:00");
      const b: BatchRow = {
        id: rng.uuid(),
        medicine_id: id,
        batch_number: `${m.name.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase()}-${String(rng.int(2300, 2699))}${String.fromCharCode(65 + k)}`,
        expiry_date: addDays(T, expiresIn),
        quantity_received: qty,
        quantity_on_hand: 0,
        unit_cost: m.price ? (cents(m.price) * 0.7 / 100).toFixed(2) : null,
        supplier: m.maker,
        received_at: iso(receivedMs),
        expiry_corrections: [],
      };
      db.batches.push(b);
      addMovement(b, "received", qty, null, null, PHARM, receivedMs);
    });
  }
  // An old, used-up batch, and a few ledger corrections.
  {
    const pcm = db.medicines[0];
    const receivedMs = at(addDays(T, -260), "10:00");
    const old: BatchRow = {
      id: rng.uuid(),
      medicine_id: pcm.id,
      batch_number: "PAR-2211A",
      expiry_date: addDays(T, -95),
      quantity_received: 300,
      quantity_on_hand: 0,
      unit_cost: "1.05",
      supplier: "Sample Pharma Ltd",
      received_at: iso(receivedMs),
      expiry_corrections: [],
    };
    db.batches.push(old);
    addMovement(old, "received", 300, null, null, PHARM, receivedMs);
    addMovement(old, "dispensed", -260, null, "Before the current system", PHARM, at(addDays(T, -150), "12:00"));
    addMovement(old, "write_off", -40, "Expired, returned to supplier", null, PHARM, at(addDays(T, -94), "10:30"));

    const batchOf = (name: string, k: number) => db.batches.filter((b) => b.medicine_id === db.medicines.find((m) => m.name === name)!.id)[k];
    addMovement(batchOf("Paracetamol", 1), "adjustment", -12, "Count differs at month-end stock take", null, PHARM, at(addDays(T, -6), "17:00"));
    addMovement(batchOf("Aspirin", 1), "write_off", -50, "Expired, set aside for return", null, PHARM, at(addDays(T, -2), "16:30"));
    addMovement(batchOf("Ciprofloxacin", 0), "adjustment", 4, "Found a carton in the ward store", null, PHARM, at(addDays(T, -1), "15:45"));
    log(at(addDays(T, -2), "16:30"), PHARM, "stock.written_off", "batch", batchOf("Aspirin", 1).id, null, { quantity: -50 });
  }
  const medicineFor = (name: string, strength: string) => medId[medKey(name, strength)];

  /* --------------------------------------------------------- services */

  for (const s of SERVICES) {
    db.services.push({
      id: rng.uuid(),
      code: s.code,
      name: s.name,
      category: s.category,
      price: s.price,
      doctor_id: null,
      department_id: s.department ? deptId[s.department] : null,
      doctor_share_percent: null,
      is_active: s.active !== false,
    });
  }
  const feeService: Record<Uuid, Uuid> = {};
  doctors.forEach(({ fx, row }, k) => {
    const id = rng.uuid();
    feeService[row.id] = id;
    db.services.push({
      id,
      code: `CONS-${fx.home}-${String(k + 1).padStart(2, "0")}`,
      name: `Consultation: ${fx.name}`,
      category: "consultation",
      price: fx.fee,
      doctor_id: row.id,
      department_id: deptId[fx.home],
      // The doctor's part of what each bill for their fee is paid (guide 3.9).
      doctor_share_percent: k % 3 === 2 ? null : k % 2 === 0 ? "70.00" : "60.00",
      is_active: fx.active !== false,
    });
  });
  const serviceByCode = (code: string) => db.services.find((s) => s.code === code)!;

  /* ------------------------------------------------ visit building blocks */

  const templatesFor = (deptIdValue: Uuid) => {
    const code = deptCode(deptIdValue);
    return VISITS.filter((v) => v.departments.includes(code));
  };

  const newAppointment = (input: {
    patient: PatientRow;
    doctor: StaffRow;
    department_id: Uuid;
    day: string;
    slot: RawSlot | null;
    reason: string;
    bookedAt: number;
    kind?: AppointmentKind;
  }): AppointmentRow => {
    const kind = input.kind ?? "scheduled";
    const a: AppointmentRow = {
      id: rng.uuid(),
      patient_id: input.patient.id,
      doctor_id: input.doctor.id,
      department_id: input.department_id,
      kind,
      status: kind === "walk_in" ? "checked_in" : "scheduled",
      queue_date: input.day,
      start_at: input.slot ? iso(input.slot.start) : null,
      end_at: input.slot ? iso(input.slot.end) : null,
      queue_number: null,
      urgent: false,
      stepped_out_at: null,
      reason_for_visit: input.reason,
      follow_up_of: null,
      referral_id: null,
      checked_in_at: null,
      called_at: null,
      completed_at: null,
      cancel_reason: null,
      created_at: iso(input.bookedAt),
      events: [],
    };
    if (kind === "walk_in") {
      a.queue_number = nextQueueNumber(input.doctor.id, input.day);
      a.checked_in_at = a.created_at;
      addEvent(a, "walked_in", FRONT, input.bookedAt);
      log(input.bookedAt, FRONT, "appointment.walk_in", "appointment", a.id, a.patient_id);
    } else {
      addEvent(a, "booked", FRONT, input.bookedAt);
      log(input.bookedAt, FRONT, "appointment.booked", "appointment", a.id, a.patient_id);
    }
    db.appointments.push(a);
    return a;
  };

  const checkIn = (a: AppointmentRow, ms: number) => {
    a.status = "checked_in";
    a.queue_number = nextQueueNumber(a.doctor_id, a.queue_date);
    a.checked_in_at = iso(ms);
    addEvent(a, "checked_in", FRONT, ms);
    log(ms, FRONT, "appointment.checked_in", "appointment", a.id, a.patient_id, { queue_number: a.queue_number });
  };
  const call = (a: AppointmentRow, ms: number, by: PersonRef) => {
    a.status = "in_consultation";
    a.called_at = iso(ms);
    addEvent(a, "called", by, ms);
    log(ms, by, "appointment.called", "appointment", a.id, a.patient_id);
  };
  const complete = (a: AppointmentRow, ms: number, by: PersonRef) => {
    a.status = "completed";
    a.completed_at = iso(ms);
    addEvent(a, "completed", by, ms);
    log(ms, by, "appointment.completed", "appointment", a.id, a.patient_id);
  };
  const noShow = (a: AppointmentRow, ms: number, by: PersonRef | null, note: string) => {
    a.status = "no_show";
    addEvent(a, "no_show", by, ms, note);
    log(ms, by, "appointment.no_show", "appointment", a.id, a.patient_id);
  };
  const cancel = (a: AppointmentRow, ms: number, reason: string) => {
    a.status = "cancelled";
    a.cancel_reason = reason;
    addEvent(a, "cancelled", FRONT, ms, reason);
    log(ms, FRONT, "appointment.cancelled", "appointment", a.id, a.patient_id);
  };

  const contentOf = (tpl: VisitTemplate, day: string): ConsultationContent => ({
    chief_complaint: tpl.chief_complaint,
    symptoms: tpl.symptoms,
    examination: tpl.examination,
    assessment_plan: tpl.assessment_plan,
    diagnoses: tpl.diagnoses.map((d) => ({ ...d })),
    follow_up_date: tpl.follow_up_days ? addDays(day, tpl.follow_up_days) : null,
    follow_up_instructions: tpl.follow_up_instructions,
  });

  type ConsultMode = "draft" | "signed" | "worked" | "amended";
  const addConsultation = (
    a: AppointmentRow,
    tpl: VisitTemplate,
    author: PersonRef,
    openedMs: number,
    doneMs: number,
    mode: ConsultMode,
  ): ConsultationRow => {
    const full = contentOf(tpl, a.queue_date);
    const v = (n: number, content: ConsultationContent, ms: number, status: "draft" | "signed", reason: string | null = null): ConsultationVersion => ({
      ...content,
      diagnoses: content.diagnoses.map((d) => ({ ...d })),
      version: n,
      status,
      recorded_by: author,
      recorded_at: iso(ms),
      change_reason: reason,
    });
    const versions: ConsultationVersion[] = [];
    if (mode === "draft") {
      versions.push(v(1, { ...full, examination: null, assessment_plan: null, diagnoses: [] }, openedMs, "draft"));
    } else if (mode === "worked") {
      versions.push(v(1, { ...full, examination: null, assessment_plan: null, diagnoses: [] }, openedMs, "draft"));
      versions.push(v(2, full, openedMs + 3 * MIN, "draft"));
      versions.push(v(3, full, doneMs, "signed"));
    } else {
      versions.push(v(1, full, openedMs, "draft"));
      versions.push(v(2, full, doneMs, "signed"));
    }
    const c: ConsultationRow = {
      id: rng.uuid(),
      appointment_id: a.id,
      created_at: iso(openedMs),
      signed_at: mode === "draft" ? null : iso(doneMs),
      author_id: author.id,
      versions,
    };
    db.consultations.push(c);
    log(openedMs, author, "consultation.opened", "consultation", c.id, a.patient_id);
    if (c.signed_at) log(doneMs, author, "consultation.signed", "consultation", c.id, a.patient_id, { version: versions.length });
    return c;
  };

  const addPrescription = (c: ConsultationRow, tpl: VisitTemplate, author: PersonRef, ms: number): PrescriptionRow | null => {
    if (!tpl.rx.length) return null;
    const rx: PrescriptionRow = {
      id: rng.uuid(),
      consultation_id: c.id,
      status: "active",
      items: tpl.rx.map((r) => ({
        id: rng.uuid(),
        medicine_id: medicineFor(r.medicine, r.strength),
        dose: r.dose,
        route: r.route,
        frequency: r.frequency,
        duration_days: r.days,
        quantity: r.quantity,
        instructions: r.instructions,
      })),
      notes: null,
      issued_by: author,
      issued_at: iso(ms),
      cancellation: null,
      override_reason: null,
      overridden_warnings: null,
    };
    db.prescriptions.push(rx);
    const appt = byId(db.appointments, c.appointment_id)!;
    log(ms, author, "prescription.issued", "prescription", rx.id, appt.patient_id, { items: rx.items.length });
    return rx;
  };

  const methods: PaymentMethod[] = ["cash", "cash", "cash", "mobile_banking", "mobile_banking", "card"];
  const referenceFor = (m: PaymentMethod) =>
    m === "mobile_banking"
      ? `MB-${rng.int(100000, 999999)}`
      : m === "card"
        ? `Card slip ${String(rng.int(1000, 9999)).padStart(6, "0")}`
        : null;

  const pay = (inv: InvoiceRow, amountCents: number, ms: number, by: PersonRef = FRONT, method?: PaymentMethod) => {
    const m = method ?? rng.pick(methods);
    const p = recordPayment(inv, amountCents, m, referenceFor(m), by, ms);
    log(ms, by, "payment.received", "payment", p.id, inv.patient_id, { amount: p.amount, receipt_number: p.receipt_number });
    return p;
  };

  type PayMode = "paid" | "partial" | "unpaid";
  const DISCOUNT_REASONS = ["Staff family discount", "Poor patient fund", "Follow-up within a week"];
  const billVisit = (
    a: AppointmentRow,
    tests: string[],
    ms: number,
    mode: PayMode,
    extraLines: NewLine[] = [],
    discountPercent = 0,
  ) => {
    const fee = byId(db.services, feeService[a.doctor_id])!;
    const lines: NewLine[] = [
      { service_id: fee.id, medicine_id: null, description: fee.name, quantity: 1, unit_price: fee.price, category: "consultation" },
      ...tests.map((code) => {
        const s = serviceByCode(code);
        return { service_id: s.id, medicine_id: null, description: s.name, quantity: 1, unit_price: s.price, category: s.category };
      }),
      ...extraLines,
    ];
    // Discounts need billing:discount, so accounts issues those invoices.
    const discount = discountPercent ? Math.round((cents(fee.price) * discountPercent) / 100 / 100) * 100 : 0;
    const issuer = discount ? ACCOUNTS : FRONT;
    const inv = createInvoice({
      patient_id: a.patient_id,
      appointment_id: a.id,
      lines,
      discount_cents: discount,
      discount_reason: discount ? rng.pick(DISCOUNT_REASONS) : null,
      issued_by: issuer,
      at: ms,
    });
    log(ms, issuer, "invoice.issued", "invoice", inv.id, a.patient_id, { number: inv.number, total: inv.total });
    const total = cents(inv.total);
    if (mode === "paid") pay(inv, total, ms + 2 * MIN);
    if (mode === "partial") pay(inv, Math.round(total / 200) * 100, ms + 2 * MIN);
    return inv;
  };

  const dispenseAll = (rx: PrescriptionRow, ms: number, payMode: PayMode) => {
    try {
      const d = dispense(
        rx,
        rx.items.map((i) => ({ prescription_item_id: i.id, quantity: i.quantity })),
        PHARM,
        ms,
      );
      const inv = byId(db.invoices, d.invoice_id)!;
      log(ms, PHARM, "prescription.dispensed", "prescription", rx.id, inv.patient_id, { invoice: inv.number });
      if (payMode === "paid") pay(inv, cents(inv.total), ms + 4 * MIN, FRONT, "cash");
      return d;
    } catch {
      return null; // out of stock in the seed: leave it undispensed
    }
  };

  const pickPatient = (pool: PatientRow[], day: string, busy: Set<Uuid>) => {
    const candidates = pool.filter((p) => registeredBy(p, day) && !busy.has(p.id));
    const p = rng.pick(candidates.length ? candidates : pool);
    busy.add(p.id);
    return p;
  };
  const poolFor = (doctor: StaffRow) => {
    const codes = (doctor.doctor?.department_ids ?? []).map(deptCode);
    if (codes.includes("PAED")) return children;
    if (codes.includes("EMR")) return db.patients;
    return adults;
  };

  const activeDoctors = doctors.filter((d) => d.row.is_active && d.user);

  /* ------------------------------------------------------------ history */

  for (let back = HISTORY_DAYS; back >= 1; back--) {
    const day = addDays(T, -back);
    const busyPatients = new Set<Uuid>();
    for (const { fx, row, user } of activeDoctors) {
      if (leaveOn(row.id, day)) continue;
      const doc = personRef(user!);
      const slots = scheduleSlots(row.id, day);
      const want = fx.busy === "demo" ? rng.int(3, 6) : rng.int(1, 3);
      const chosen: RawSlot[] = [];
      for (let k = 0; k < want && slots.length; k++) chosen.push(slots.splice(rng.int(0, slots.length - 1), 1)[0]);
      chosen.sort((x, y) => x.start - y.start);

      const visits: { a: AppointmentRow; tpl: VisitTemplate; start: number }[] = [];
      for (const slot of chosen) {
        const tpl = rng.pick(templatesFor(slot.department_id).length ? templatesFor(slot.department_id) : VISITS);
        const patient = pickPatient(poolFor(row), day, busyPatients);
        const bookedAt = at(addDays(day, -rng.int(1, 10)), "10:00") + rng.int(0, 420) * MIN;
        const a = newAppointment({ patient, doctor: row, department_id: slot.department_id, day, slot, reason: tpl.reason, bookedAt });
        visits.push({ a, tpl, start: slot.start });
      }
      // Emergency sees walk-ins.
      if (fx.home === "EMR" || fx.departments.includes("EMR")) {
        const emr = deptId.EMR;
        for (let k = 0, n = rng.int(0, 2); k < n; k++) {
          const tpl = rng.pick(templatesFor(emr));
          const patient = pickPatient(db.patients, day, busyPatients);
          const start = at(day, "11:00") + rng.int(0, 300) * MIN;
          const a = newAppointment({ patient, doctor: row, department_id: emr, day, slot: null, reason: tpl.reason, bookedAt: start - 10 * MIN, kind: "walk_in" });
          visits.push({ a, tpl, start });
        }
      }
      visits.sort((x, y) => x.start - y.start);

      for (const { a, tpl, start } of visits) {
        const roll = rng.next();
        if (a.kind === "scheduled" && roll < 0.08) {
          cancel(a, Math.min(start - 3 * HOUR, Date.parse(a.created_at) + 20 * HOUR), rng.pick(["Patient asked to cancel", "Patient travelling", "Booked twice by mistake"]));
          continue;
        }
        if (a.kind === "scheduled" && roll < 0.17) {
          noShow(a, past(at(addDays(day, 1), "01:00"), 5), null, "Didn't arrive");
          continue;
        }
        if (a.kind === "scheduled") checkIn(a, start - rng.int(5, 25) * MIN);
        const calledAt = start + rng.int(0, 10) * MIN;
        if (roll > 0.97) {
          noShow(a, past(at(addDays(day, 1), "01:00"), 5), null, "Left without being seen");
          continue;
        }
        call(a, calledAt, doc);
        const doneAt = calledAt + rng.int(8, 18) * MIN;
        complete(a, doneAt, doc);

        const mode: ConsultMode = rng.chance(0.08) ? "draft" : rng.chance(0.2) ? "worked" : "signed";
        const c = addConsultation(a, tpl, doc, calledAt + 2 * MIN, doneAt - MIN, mode);
        const rx = rng.chance(0.75) ? addPrescription(c, tpl, doc, doneAt - MIN) : null;
        const tests = tpl.tests.filter(() => rng.chance(0.6));
        const payRoll = rng.next();
        billVisit(
          a,
          tests,
          doneAt + 6 * MIN,
          payRoll < 0.84 ? "paid" : payRoll < 0.92 ? "partial" : "unpaid",
          [],
          rng.chance(0.06) ? rng.pick([10, 20, 50]) : 0,
        );
        if (rx && back <= 12 && rng.chance(0.5)) dispenseAll(rx, doneAt + 35 * MIN, rng.chance(0.8) ? "paid" : "unpaid");
      }
    }
  }

  // RF-000001: an X-ray charged twice three days ago, refunded by accounts.
  {
    const day = addDays(T, -3);
    const patient = adults.find((p) => registeredBy(p, day) && p.patient_number === "P-000014") ?? adults[5];
    const xr = serviceByCode("IMG-XR-CHEST");
    const issuedMs = at(day, "11:40");
    const inv = createInvoice({
      patient_id: patient.id,
      appointment_id: null,
      lines: [{ service_id: xr.id, medicine_id: null, description: xr.name, quantity: 2, unit_price: xr.price, category: "imaging" }],
      issued_by: FRONT,
      at: issuedMs,
    });
    const p = pay(inv, cents(inv.total), issuedMs + 3 * MIN, FRONT, "cash");
    const r = recordRefund(p, cents(xr.price), "cash", "Charged twice for the X-ray", ACCOUNTS, at(day, "15:20"));
    log(at(day, "15:20"), ACCOUNTS, "refund.created", "refund", r.id, patient.id, { number: r.number, amount: r.amount });
  }

  /* -------------------------------------------------------------- today */

  type TodayStatus = "completed" | "no_show" | "in_consultation" | "checked_in" | "cancelled" | "scheduled" | "walk_in";
  interface PlanItem {
    status: TodayStatus;
    offset: number;
    patient?: PatientRow;
    consult?: ConsultMode;
    pay?: PayMode;
    special?: "notes" | "void" | "rx_reissued" | "dispensed" | "rescheduled";
  }

  const buildToday = (doctor: StaffRow, user: UserRow, plan: PlanItem[]) => {
    const doc = personRef(user);
    const slots = scheduleSlots(doctor.id, T);
    const busyPatients = new Set<Uuid>(
      db.appointments.filter((a) => a.queue_date === T).map((a) => a.patient_id),
    );
    const offsets = plan.filter((p) => p.status !== "walk_in").map((p) => p.offset);
    const minOff = Math.min(0, ...offsets);
    const maxOff = Math.max(0, ...offsets);
    if (slots.length < maxOff - minOff + 1) return;
    let idx = slots.findIndex((s) => s.start > NOW);
    if (idx < 0) idx = slots.length;
    const pivot = Math.min(Math.max(idx, -minOff), slots.length - 1 - maxOff);

    // Arrival order = plan order; spacing keeps every arrival in the past.
    const arrived = plan.filter((p) => ["completed", "in_consultation", "checked_in", "walk_in"].includes(p.status));
    let arrivalNo = 0;

    for (const item of plan) {
      const slot = item.status === "walk_in" ? null : slots[pivot + item.offset];
      const tpls = templatesFor(slot?.department_id ?? doctor.doctor!.department_ids[0]);
      const tpl = rng.pick(tpls.length ? tpls : VISITS);
      const patient = item.patient ?? pickPatient(poolFor(doctor), T, busyPatients);
      busyPatients.add(patient.id);
      const isArrival = arrived.includes(item);
      const arrivalAt = isArrival
        ? Math.min(slot ? slot.start - 10 * MIN : NOW - 4 * MIN, NOW - (arrived.length - arrivalNo++) * 12 * MIN)
        : 0;

      const bookedAt = item.status === "walk_in" ? arrivalAt : past(at(addDays(T, -rng.int(1, 6)), "10:00") + rng.int(0, 400) * MIN, 60);
      const a = newAppointment({
        patient,
        doctor,
        department_id: slot?.department_id ?? doctor.doctor!.department_ids[0],
        day: T,
        slot,
        reason: tpl.reason,
        bookedAt,
        kind: item.status === "walk_in" ? "walk_in" : "scheduled",
      });

      switch (item.status) {
        case "scheduled":
          if (item.special === "rescheduled" && slot) {
            const from = slot.start - 24 * HOUR;
            const movedAt = past(at(addDays(T, -1), "16:30"), 30);
            addEvent(a, "rescheduled", FRONT, movedAt, "Patient asked for a later day", { from_start_at: iso(from), to_start_at: iso(slot.start) });
          }
          break;
        case "cancelled":
          cancel(a, past(at(T, "08:15"), 90), "Patient called to say they are unwell and can't travel");
          break;
        case "no_show":
          noShow(a, past((slot?.start ?? NOW) + 40 * MIN, 20), FRONT, "Didn't arrive");
          break;
        case "checked_in":
          checkIn(a, arrivalAt);
          break;
        case "walk_in":
          break;
        case "in_consultation":
          checkIn(a, arrivalAt);
          call(a, Math.min(arrivalAt + 6 * MIN, NOW - MIN), doc);
          break;
        case "completed": {
          checkIn(a, arrivalAt);
          const calledAt = arrivalAt + 5 * MIN;
          const doneAt = arrivalAt + 11 * MIN;
          call(a, calledAt, doc);
          complete(a, doneAt, doc);
          const c = addConsultation(a, tpl, doc, calledAt + MIN, doneAt - MIN, item.consult ?? "signed");
          if (item.consult === "amended") {
            const last = c.versions[c.versions.length - 1];
            c.versions.push({
              ...last,
              version: last.version + 1,
              diagnoses: [...last.diagnoses.map((d) => ({ ...d })), { kind: "secondary", description: "Iron deficiency anaemia", icd10_code: "D50.9" }],
              assessment_plan: `${last.assessment_plan ?? ""}. CBC shows Hb 9.8 g/dl: add iron`.replace(/^\. /, ""),
              recorded_at: iso(past(doneAt + 50 * MIN, 8)),
              change_reason: "Added anaemia after the CBC report came back",
            });
            log(past(doneAt + 50 * MIN, 8), doc, "consultation.amended", "consultation", c.id, a.patient_id, { version: c.versions.length });
          }
          let rx: PrescriptionRow | null = null;
          if (item.consult !== "draft") rx = addPrescription(c, tpl, doc, doneAt - MIN);
          if (rx && item.special === "rx_reissued") {
            rx.status = "cancelled";
            rx.cancellation = { reason: "Wrong duration; reissued", cancelled_by: doc, cancelled_at: iso(doneAt) };
            log(doneAt, doc, "prescription.cancelled", "prescription", rx.id, a.patient_id);
            rx = addPrescription(c, tpl, doc, doneAt + 30_000);
          }
          if (item.special === "notes") {
            const n1 = { id: rng.uuid(), consultation_id: c.id, kind: "nursing_note" as const, text: "Triage: BP 150/95, pulse 88/min, temp 98.6°F, SpO2 98%. Weight 64 kg.", author: NURSE, created_at: iso(arrivalAt + 2 * MIN), corrects_note_id: null };
            const n2 = { id: rng.uuid(), consultation_id: c.id, kind: "doctor_note" as const, text: "Discussed diet and the warning signs. Daughter to bring the glucose diary next visit.", author: doc, created_at: iso(doneAt), corrects_note_id: null };
            const n3 = { id: rng.uuid(), consultation_id: c.id, kind: "progress_note" as const, text: "Observed for 30 minutes after the injection; no reaction. Sent home.", author: NURSE, created_at: iso(past(doneAt + 35 * MIN, 6)), corrects_note_id: null };
            const n4 = { id: rng.uuid(), consultation_id: c.id, kind: "progress_note" as const, text: "Correction: observed for 20 minutes (not 30) after the injection; no reaction. Sent home.", author: NURSE, created_at: iso(past(doneAt + 40 * MIN, 5)), corrects_note_id: n3.id };
            db.notes.push(n1, n2, n3, n4);
          }
          const testCodes = tpl.tests.slice(0, 1);
          if (item.special === "void") {
            const echo = serviceByCode("CARD-ECHO");
            const wrong = billVisit(a, [], doneAt + 4 * MIN, "unpaid", [
              { service_id: echo.id, medicine_id: null, description: echo.name, quantity: 1, unit_price: echo.price, category: "imaging" },
            ]);
            wrong.void = { reason: "Wrong service selected: echo instead of ECG", voided_by: ACCOUNTS, voided_at: iso(past(doneAt + 9 * MIN, 3)) };
            log(Date.parse(wrong.void.voided_at), ACCOUNTS, "invoice.voided", "invoice", wrong.id, a.patient_id, { number: wrong.number });
            billVisit(a, ["CARD-ECG"], past(doneAt + 10 * MIN, 2), item.pay ?? "paid");
          } else {
            billVisit(a, testCodes, doneAt + 5 * MIN, item.pay ?? "paid");
          }
          if (rx && item.special === "dispensed") dispenseAll(rx, past(doneAt + 25 * MIN, 4), "unpaid");
          break;
        }
      }
    }
  };

  // The demo doctor's day: every status, the fullest queue.
  const allergic = (n: number) => patientNo(n);
  const walkInNew = db.patients[db.patients.length - 1];
  buildToday(demo.row, demo.user!, [
    { status: "completed", offset: -6, consult: "worked", pay: "paid", special: "dispensed" },
    { status: "completed", offset: -5, consult: "amended", pay: "partial", special: "rx_reissued" },
    { status: "no_show", offset: -4 },
    { status: "completed", offset: -3, consult: "draft", pay: "unpaid" },
    { status: "completed", offset: -2, consult: "signed", pay: "paid", special: "notes" },
    { status: "in_consultation", offset: -1, patient: allergic(9) },
    { status: "checked_in", offset: 0 },
    { status: "checked_in", offset: 1, patient: allergic(21) },
    { status: "cancelled", offset: 2 },
    { status: "scheduled", offset: 3 },
    { status: "scheduled", offset: 4, special: "rescheduled" },
    { status: "scheduled", offset: 5 },
    { status: "walk_in", offset: 0, patient: walkInNew },
  ]);
  // The walk-in came in short of breath: marked urgent, so called in before the others (guide 3.4).
  {
    const urgent = db.appointments.find((a) => a.doctor_id === demo.row.id && a.queue_date === T && a.kind === "walk_in");
    if (urgent) {
      urgent.urgent = true;
      urgent.reason_for_visit = "Short of breath since this morning";
      addEvent(urgent, "marked_urgent", FRONT, Date.parse(urgent.created_at) + MIN);
    }
  }

  const others = activeDoctors.slice(1);
  for (const { fx, row, user } of others) {
    if (leaveOn(row.id, T)) continue;
    switch (fx.busy) {
      case "high":
        buildToday(row, user!, [
          { status: "completed", offset: -4, pay: "paid", special: "void" },
          { status: "completed", offset: -3, pay: "paid" },
          { status: "no_show", offset: -2 },
          { status: "in_consultation", offset: -1 },
          { status: "checked_in", offset: 0 },
          { status: "checked_in", offset: 1 },
          { status: "scheduled", offset: 2 },
          { status: "scheduled", offset: 3 },
        ]);
        break;
      case "medium":
        buildToday(row, user!, [
          { status: "completed", offset: -2, pay: rng.chance(0.5) ? "paid" : "unpaid" },
          { status: "completed", offset: -1, consult: "draft", pay: "paid" },
          { status: "checked_in", offset: 0 },
          ...(fx.home === "EMR" ? [{ status: "walk_in" as const, offset: 0 }] : []),
          { status: "scheduled", offset: 2 },
        ]);
        break;
      case "low":
        buildToday(row, user!, [
          { status: "completed", offset: -1, pay: "paid" },
          { status: "cancelled", offset: 1 },
          { status: "scheduled", offset: 2 },
        ]);
        break;
      default:
        break;
    }
  }

  /* ---------------------------------------------------------- upcoming */

  for (let ahead = 1; ahead <= UPCOMING_DAYS; ahead++) {
    const day = addDays(T, ahead);
    const busyPatients = new Set<Uuid>();
    for (const { fx, row } of activeDoctors) {
      if (leaveOn(row.id, day)) continue;
      const slots = scheduleSlots(row.id, day);
      const want = Math.min(slots.length, fx.busy === "demo" ? rng.int(3, 6) : rng.int(0, 3));
      for (let k = 0; k < want; k++) {
        const slot = slots.splice(rng.int(0, slots.length - 1), 1)[0];
        const tpls = templatesFor(slot.department_id);
        const tpl = rng.pick(tpls.length ? tpls : VISITS);
        const patient = pickPatient(poolFor(row), T, busyPatients);
        newAppointment({
          patient,
          doctor: row,
          department_id: slot.department_id,
          day,
          slot,
          reason: ahead > 7 && rng.chance(0.4) ? `Follow-up: ${tpl.reason.toLowerCase()}` : tpl.reason,
          bookedAt: past(at(addDays(T, -rng.int(0, 8)), "09:30") + rng.int(0, 480) * MIN, 30),
        });
      }
    }
  }

  /* ------------------------------------------------------ recent admin */

  const nadia = userByEmail["nadia.islam@demo.test"];
  log(Date.parse(nadia.created_at), ADMIN, "user.invited", "user", nadia.id, null, { email: nadia.email });
  const rubel = userByEmail["rubel.mia@demo.test"];
  log(at(addDays(T, -1), "17:45"), ADMIN, "user.deactivated", "user", rubel.id);
  for (const email of ["frontdesk@demo.test", "doctor@demo.test", "nurse@demo.test", "pharmacist@demo.test"]) {
    const u = userByEmail[email];
    log(past(at(T, "08:30") + rng.int(0, 40) * MIN, 120), personRef(u), "auth.login", "user", u.id);
  }
  log(past(at(addDays(T, -1), "14:00"), 60), MANAGER, "schedule.replaced", "doctor", doctorNamed("Dr Shahida Akter").id);
  log(past(at(addDays(T, -2), "10:00"), 60), null, "auth.login_failed", null, null, null, { email: "frontdesk@demo.test" });

  /* ------------------------------------------------ merged duplicate */

  // Patient 12 registered a second time a week ago, merged back the next day (guide 3.2).
  // Search skips it; opening its number shows the "Merged into" banner.
  const kept = patientNo(12);
  const dupAt = at(addDays(T, -7), "10:15");
  const dup: PatientRow = {
    ...kept,
    id: rng.uuid(),
    patient_number: nextNumber("patient"),
    national_id: null,
    created_at: iso(dupAt),
    updated_at: iso(dupAt + 24 * HOUR),
    merged_into: { id: kept.id, patient_number: kept.patient_number, full_name: kept.full_name, sex: kept.sex, date_of_birth: kept.date_of_birth, phone: kept.phone },
    merged_at: iso(dupAt + 24 * HOUR),
    merged_by: ADMIN,
  };
  db.patients.push(dup);
  log(dupAt, FRONT, "patient.created", "patient", dup.id, dup.id, { patient_number: dup.patient_number });
  log(dupAt + 24 * HOUR, ADMIN, "patient.merged", "patient", dup.id, kept.id, { into: kept.patient_number });

  /* ------------------------------------------ follow-ups and referrals */

  // Guide 3.3: a later visit of the same patient counts for a follow-up only when booked
  // with `follow_up_of`. Link the first few: some attended, some upcoming; the rest stay
  // due or missed.
  {
    const asked = db.consultations
      .map((c) => ({ c, a: byId(db.appointments, c.appointment_id)!, date: c.versions[c.versions.length - 1].follow_up_date }))
      // The latest first, so some land in the follow-up list's default range.
      .filter((x): x is typeof x & { date: string } => !!x.date && x.date >= addDays(T, -14) && x.date <= addDays(T, 30))
      .sort((x, y) => y.date.localeCompare(x.date));
    let attended = 0;
    let booked = 0;
    for (const x of asked) {
      const later = db.appointments
        .filter((a) => a.patient_id === x.a.patient_id && a.queue_date > x.a.queue_date && !a.follow_up_of)
        .sort((p, q) => p.queue_date.localeCompare(q.queue_date));
      // Attended: a visit on or after a few days before the date asked for.
      const done = later.find((a) => a.status === "completed" && a.queue_date >= addDays(x.date, -3));
      const upcoming = later.find((a) => a.status === "scheduled");
      if (done && attended < 3) {
        done.follow_up_of = x.c.id;
        attended += 1;
      } else if (upcoming && booked < 3) {
        upcoming.follow_up_of = x.c.id;
        booked += 1;
      }
    }
  }

  // Referrals from signed consultations: one booked with the colleague, one urgent to a
  // department, one to a named doctor, one cancelled by the referring doctor.
  {
    const signed = db.consultations
      .filter((c) => c.signed_at)
      .map((c) => ({ c, a: byId(db.appointments, c.appointment_id)! }))
      .sort((x, y) => y.a.queue_date.localeCompare(x.a.queue_date));
    const doctorStaff = db.staff.filter((st) => st.doctor && st.is_active);
    const refer = (
      from: { c: ConsultationRow; a: AppointmentRow },
      deptId: string,
      toDoctorId: string | null,
      urgency: "routine" | "urgent",
      reason: string,
      cancelled?: string,
    ) => {
      const by = personRef(db.users.find((u) => u.id === from.c.author_id)!);
      const ms = Date.parse(from.c.signed_at!) + 2 * MIN;
      const r: ReferralRow = {
        id: rng.uuid(),
        consultation_id: from.c.id,
        patient_id: from.a.patient_id,
        from_doctor_id: from.a.doctor_id,
        to_department_id: deptId,
        to_doctor_id: toDoctorId,
        urgency,
        reason,
        referred_by: by,
        referred_at: iso(ms),
        cancellation: cancelled ? { reason: cancelled, cancelled_by: by, cancelled_at: iso(ms + HOUR) } : null,
      };
      db.referrals.push(r);
      log(ms, by, "referral.made", "referral", r.id, r.patient_id);
      return r;
    };
    // Booked: a patient with an upcoming visit to another doctor.
    const withVisit = signed.find((x) =>
      db.appointments.some((a) => a.patient_id === x.a.patient_id && a.status === "scheduled" && a.doctor_id !== x.a.doctor_id && !a.referral_id),
    );
    if (withVisit) {
      const visit = db.appointments.find((a) => a.patient_id === withVisit.a.patient_id && a.status === "scheduled" && a.doctor_id !== withVisit.a.doctor_id)!;
      const r = refer(withVisit, visit.department_id, visit.doctor_id, "routine", "Second opinion on persistent symptoms, please assess and advise.");
      visit.referral_id = r.id;
    }
    const others = signed.filter((x) => x !== withVisit);
    const otherDoctor = (from: AppointmentRow) => doctorStaff.find((st) => st.id !== from.doctor_id && st.doctor!.department_ids.length)!;
    if (others[0]) {
      const d = otherDoctor(others[0].a);
      refer(others[0], d.doctor!.department_ids[0], null, "urgent", "Worsening chest pain on exertion; please see today if possible.");
    }
    if (others[1]) {
      const d = otherDoctor(others[1].a);
      refer(others[1], d.doctor!.department_ids[0], d.id, "routine", "Review of long-standing joint pain and stiffness.");
    }
    if (others[2]) {
      const d = otherDoctor(others[2].a);
      refer(others[2], d.doctor!.department_ids[0], null, "routine", "Skin rash not settling with first-line treatment.", "Rash settled at review; referral no longer needed.");
    }
  }

  // Certificates and letters from Dr Farhana Rahman's (doctor@) latest signed visits:
  // a sick-leave certificate with the diagnosis, an attendance one, a letter to an
  // outside hospital, and one letter cancelled (reissued with a corrected address).
  {
    const farhana = db.users.find((u) => u.email === "doctor@demo.test")!;
    const by = personRef(farhana);
    const hers = db.consultations
      .filter((c) => c.signed_at && c.author_id === farhana.id)
      .map((c) => ({ c, a: byId(db.appointments, c.appointment_id)! }))
      .sort((x, y) => y.a.queue_date.localeCompare(x.a.queue_date));
    const base = (x: (typeof hers)[number], minutes: number) => ({
      id: rng.uuid(),
      consultation_id: x.c.id,
      patient_id: x.a.patient_id,
      doctor_id: x.a.doctor_id,
      issued_by: by,
      issued_at: iso(Date.parse(x.c.signed_at!) + minutes * MIN),
      cancellation: null,
    });
    const certify = (x: (typeof hers)[number], row: Omit<CertificateRow, keyof ReturnType<typeof base> | "number" | "diagnosis">, showDiagnosis: boolean) => {
      const c: CertificateRow = { ...base(x, 3), number: nextNumber("certificate"), diagnosis: showDiagnosis ? diagnosisLine(x.c.versions.at(-1)!) : null, ...row };
      db.certificates.push(c);
      log(Date.parse(c.issued_at), by, "certificate.issued", "certificate", c.id, c.patient_id);
    };
    const write = (x: (typeof hers)[number], minutes: number, row: Pick<ReferralLetterRow, "referred_to" | "urgency" | "reason" | "clinical_summary">) => {
      const l: ReferralLetterRow = { ...base(x, minutes), number: nextNumber("referralLetter"), diagnosis: diagnosisLine(x.c.versions.at(-1)!), ...row };
      db.referralLetters.push(l);
      log(Date.parse(l.issued_at), by, "referral_letter.issued", "referral_letter", l.id, l.patient_id);
      return l;
    };
    const withDiagnosis = hers.find((x) => x.c.versions.at(-1)!.diagnoses.length);
    if (withDiagnosis) {
      const d = withDiagnosis.a.queue_date;
      certify(withDiagnosis, { kind: "sick_leave", unfit_from: d, unfit_until: addDays(d, 4), fit_from: null, remarks: "Advised rest at home." }, true);
    }
    const other = hers.find((x) => x !== withDiagnosis);
    if (other) certify(other, { kind: "attendance", unfit_from: null, unfit_until: null, fit_from: null, remarks: null }, false);
    const lettered = hers[2] ?? hers[0];
    if (lettered) {
      const old = write(lettered, 5, {
        referred_to: "Cardiology, Sample Medical College",
        urgency: "routine",
        reason: "Echocardiography and specialist opinion.",
        clinical_summary: "Exertional breathlessness for three months. No chest pain.",
      });
      old.cancellation = { reason: "Wrong hospital named; reissued.", cancelled_by: by, cancelled_at: iso(Date.parse(old.issued_at) + 4 * MIN) };
      write(lettered, 10, {
        referred_to: "Dr A. Rahman, Cardiology, Sample Heart Institute",
        urgency: "routine",
        reason: "Echocardiography and specialist opinion.",
        clinical_summary: "Exertional breathlessness for three months. No chest pain.",
      });
    }
  }

  // Dr Farhana Rahman's (doctor@) prescription templates. "Dyspepsia" still names
  // Ranitidine, taken out of use since, so it shows as needing a change.
  {
    const farhana = db.users.find((u) => u.email === "doctor@demo.test")!;
    const med = (name: string, strength?: string) => db.medicines.find((m) => m.name === name && (!strength || m.strength === strength))!.id;
    const at = iso(Date.parse(`${addDays(T, -40)}T10:00:00Z`));
    const template = (name: string, notes: string | null, items: Omit<PrescriptionItemRow, "id">[]) =>
      db.prescriptionTemplates.push({
        id: rng.uuid(),
        owner_id: farhana.id,
        name,
        notes,
        items: items.map((i) => ({ ...i, id: rng.uuid() })),
        created_at: at,
        updated_at: at,
      });
    template("Fever, adult", "Plenty of fluids. Come back if the fever lasts more than 3 days.", [
      { medicine_id: med("Paracetamol", "500 mg"), dose: "1 tablet", route: "oral", frequency: "Every 6 hours as needed", duration_days: 3, quantity: 12, instructions: "Not more than 8 tablets a day" },
    ]);
    template("Type 2 diabetes, starting", null, [
      { medicine_id: med("Metformin"), dose: "1 tablet", route: "oral", frequency: "Twice daily", duration_days: 30, quantity: 60, instructions: "With meals" },
      { medicine_id: med("Atorvastatin"), dose: "1 tablet", route: "oral", frequency: "At night", duration_days: 30, quantity: 30, instructions: null },
    ]);
    template("Dyspepsia", null, [
      { medicine_id: med("Ranitidine"), dose: "1 tablet", route: "oral", frequency: "Twice daily", duration_days: 14, quantity: 28, instructions: null },
      { medicine_id: med("Antacid"), dose: "10 ml", route: "oral", frequency: "After meals", duration_days: 7, quantity: 1, instructions: "Shake well" },
    ]);
  }

  /* ------------------------------------------------------ purchasing */

  // Guide 3.10: the makers the batches name are the suppliers (one more, no longer used).
  // The pharmacy writes orders, the manager approves them, the pharmacy receives them.
  const makers = [...new Set(db.batches.map((b) => b.supplier).filter((x): x is string => !!x))].sort();
  const contactOf = ["Rafiq Hossain", "Nasima Begum", "Tarek Aziz", "Shamim Ahmed", "Mousumi Roy", "Jamal Uddin"];
  makers.forEach((name, i) => {
    const t = iso(at(addDays(T, -120 + i), "11:00"));
    db.suppliers.push({
      id: rng.uuid(),
      name,
      contact_person: contactOf[i % contactOf.length],
      phone: `+88017${String(10000000 + i * 1234567).slice(0, 8)}`,
      email: `orders@${name.toLowerCase().replace(/[^a-z]+/g, "")}.example`,
      address: `${12 + i} Industrial Area, Tejgaon, Dhaka`,
      is_active: true,
      created_at: t,
      updated_at: t,
    });
  });
  const oldT = iso(at(addDays(T, -200), "11:00"));
  db.suppliers.push({ id: rng.uuid(), name: "Old Distributors", contact_person: null, phone: null, email: null, address: null, is_active: false, created_at: oldT, updated_at: oldT });
  const supplierNamed = (n: string) => db.suppliers.find((x) => x.name === n)!;
  const medNamed = (n: string) => db.medicines.find((m) => m.name === n)!;
  type Order = { supplier: string; back: number; status: PurchaseOrderStatus; lines: [string, number, string | null][]; note?: string; rejected?: string };
  const orders: Order[] = [
    { supplier: "Demo Labs", back: 21, status: "approved", lines: [["Amoxicillin", 600, "5.20"], ["Metformin", 1000, "2.40"]] },
    { supplier: "Sample Pharma Ltd", back: 9, status: "approved", lines: [["Omeprazole", 900, "3.80"], ["Amlodipine", 800, "3.10"], ["Cetirizine", 500, null]], note: "Deliver before noon, back gate" },
    { supplier: "Demo Labs", back: 1, status: "submitted", lines: [["Azithromycin", 200, "22.00"], ["Clopidogrel", 300, "7.50"]] },
    { supplier: "Example Healthcare", back: 3, status: "draft", lines: [["Ciprofloxacin", 400, "8.00"], ["Zinc", 100, "24.00"]], rejected: "Ciprofloxacin is cheaper from Demo Labs this month; check the price" },
    { supplier: "Example Biotech", back: 0, status: "draft", lines: [["Normal saline", 240, "62.00"]] },
  ];
  for (const ord of orders) {
    const created = at(addDays(T, -ord.back), "10:30");
    const o: PurchaseOrderRow = {
      id: rng.uuid(),
      number: nextNumber("purchaseOrder"),
      supplier_id: supplierNamed(ord.supplier).id,
      status: ord.status,
      note: ord.note ?? null,
      created_by: PHARM,
      created_at: iso(created),
      submitted_at: ord.status === "draft" ? null : iso(created + 20 * MIN),
      approved_by: ord.status === "approved" ? MANAGER : null,
      approved_at: ord.status === "approved" ? iso(created + 3 * HOUR) : null,
      closed_by: null,
      closed_at: null,
      close_reason: null,
      rejection_reason: ord.rejected ?? null,
      lines: ord.lines.map(([name, quantity, cost]) => ({ id: rng.uuid(), medicine_id: medNamed(name).id, quantity, unit_cost: cost })),
    };
    db.purchaseOrders.push(o);
    log(created, PHARM, "purchase_order.created", "purchase_order", o.id, null, { number: o.number });
    if (o.approved_at) log(Date.parse(o.approved_at), MANAGER, "purchase_order.approved", "purchase_order", o.id, null, { number: o.number });
  }
  // The older order arrived in full; the newer one in part, one line dearer than agreed.
  const receive = (o: PurchaseOrderRow, back: number, challan: string, parts: [number, number, string | null][]) => {
    const ms = at(addDays(T, -back), "14:15");
    const d: DeliveryRow = { id: rng.uuid(), number: nextNumber("delivery"), order_id: o.id, challan_number: challan, note: null, received_by: PHARM, received_at: iso(ms), lines: [] };
    parts.forEach(([lineIndex, quantity, cost], k) => {
      const line = o.lines[lineIndex];
      const med = byId(db.medicines, line.medicine_id)!;
      const batch: BatchRow = {
        id: rng.uuid(),
        medicine_id: med.id,
        batch_number: `${med.name.slice(0, 3).toUpperCase()}-${7100 + db.deliveries.length * 10 + k}`,
        expiry_date: addDays(T, 540 + k * 30),
        quantity_received: quantity,
        quantity_on_hand: 0,
        unit_cost: cost ?? line.unit_cost,
        supplier: supplierNamed(ord(o)).name,
        received_at: iso(ms),
        expiry_corrections: [],
      };
      db.batches.push(batch);
      addMovement(batch, "received", quantity, null, d.number, PHARM, ms);
      d.lines.push({ id: rng.uuid(), order_line_id: line.id, batch_id: batch.id, quantity, unit_cost: cost ?? line.unit_cost });
    });
    db.deliveries.push(d);
    log(ms, PHARM, "delivery.received", "delivery", d.id, null, { number: d.number });
  };
  const ord = (o: PurchaseOrderRow) => db.suppliers.find((x) => x.id === o.supplier_id)!.name;
  const [fullOrder, partOrder] = db.purchaseOrders;
  receive(fullOrder, 18, "DL/2291", [[0, 600, null], [1, 1000, null]]);
  receive(partOrder, 6, "SP-55120", [[0, 600, "4.10"], [1, 800, null]]);

  // Supplier accounts: the accountant records the bills, the admin pays them (nobody pays
  // a bill they recorded). Demo Labs is part paid and overdue, with a bounced transfer and
  // some damaged stock sent back; Sample Pharma billed 100.00 more than its delivery cost;
  // Example Healthcare has an older bill from before the system, well overdue.
  const [dl1, dl2] = db.deliveries;
  const bill = (supplier: string, invoiceNumber: string, back: number, dueIn: number, amount: string, deliveries: DeliveryRow[]) => {
    const t = at(addDays(T, -back), "12:00");
    const inv: SupplierInvoiceRow = {
      id: rng.uuid(),
      number: nextNumber("supplierInvoice"),
      supplier_id: supplierNamed(supplier).id,
      invoice_number: invoiceNumber,
      invoice_date: addDays(T, -back),
      due_date: addDays(T, -back + dueIn),
      amount,
      note: null,
      delivery_ids: deliveries.map((d) => d.id),
      recorded_by: ACCOUNTS,
      recorded_at: iso(t),
      cancellation: null,
    };
    db.supplierInvoices.push(inv);
    log(t, ACCOUNTS, "supplier_invoice.recorded", "supplier_invoice", inv.id, null, { number: inv.number, amount });
  };
  const paySupplier = (supplier: string, back: number, amount: string, reference: string, reversed?: string) => {
    const t = at(addDays(T, -back), "15:30");
    const p: SupplierPaymentRow = {
      id: rng.uuid(),
      number: nextNumber("supplierPayment"),
      supplier_id: supplierNamed(supplier).id,
      amount,
      method: "bank_transfer",
      reference,
      note: null,
      cash_shift_id: null,
      paid_by: ADMIN,
      paid_at: iso(t),
      reversal: reversed ? { reason: reversed, reversed_by: ADMIN, reversed_at: iso(t + 26 * HOUR), cash_shift_id: null } : null,
    };
    db.supplierPayments.push(p);
    log(t, ADMIN, "supplier_payment.made", "supplier_payment", p.id, null, { number: p.number, amount });
  };
  bill("Example Healthcare", "EH-9921", 80, 30, "12400.00", []);
  paySupplier("Example Healthcare", 45, "4000.00", "TRX 71554");
  bill("Demo Labs", "DLB/24/1187", 17, 7, "5520.00", [dl1]);
  paySupplier("Demo Labs", 14, "1000.00", "TRX 87911", "The transfer bounced: wrong account number");
  paySupplier("Demo Labs", 12, "3000.00", "TRX 88120");
  bill("Sample Pharma Ltd", "SP-INV-55120", 5, 30, "5040.00", [dl2]);
  {
    const t = at(addDays(T, -15), "11:10");
    const amox = dl1.lines[0];
    const r: SupplierReturnRow = {
      id: rng.uuid(),
      number: nextNumber("supplierReturn"),
      supplier_id: supplierNamed("Demo Labs").id,
      reason: "damaged",
      note: "Crushed carton",
      returned_by: PHARM,
      returned_at: iso(t),
      lines: [{ delivery_line_id: amox.id, quantity: 20, unit_credit: amox.unit_cost! }],
    };
    addMovement(byId(db.batches, amox.batch_id)!, "supplier_return", -20, null, r.number, PHARM, t);
    db.supplierReturns.push(r);
    log(t, PHARM, "supplier_return.recorded", "supplier_return", r.id, null, { number: r.number });
  }

  /* ------------------------------------------- counter sales, returns */

  // Guide 3.10: three over-the-counter sales by the pharmacy. One two days ago was paid in
  // cash; yesterday's buyer brought back part of theirs before paying; today's is unpaid.
  const otcMed = (name: string) => db.medicines.find((m) => m.name === name && m.otc && m.unit_price)!;
  const sales: { back: number; time: string; buyer: PatientRow; items: [string, number][] }[] = [
    { back: 2, time: "11:20", buyer: adults[3], items: [["Paracetamol", 20], ["Antacid", 1]] },
    { back: 1, time: "16:05", buyer: adults[5], items: [["Cetirizine", 10], ["Omeprazole", 14]] },
    { back: 0, time: "09:10", buyer: adults[7], items: [["Paracetamol", 10]] },
  ];
  for (const sale of sales) {
    const ms = Math.min(at(addDays(T, -sale.back), sale.time), Date.now() - 20 * MIN);
    const d = sellOverTheCounter(
      sale.buyer.id,
      sale.items.map(([name, quantity]) => ({ medicine_id: otcMed(name).id, quantity })),
      null,
      PHARM,
      ms,
      () => undefined,
    );
    const inv = byId(db.invoices, d.invoice_id)!;
    log(ms, PHARM, "pharmacy.sold_over_the_counter", "dispensation", d.id, sale.buyer.id, { invoice_id: inv.id });
    if (sale.back === 2) pay(inv, cents(inv.total), ms + 3 * MIN, FRONT, "cash");
    if (sale.back === 1) {
      // Seven omeprazole capsules back, unopened: the bill drops by their billed price.
      const line = d.lines.find((l) => l.medicine_id === otcMed("Omeprazole").id)!;
      const backMs = ms + 40 * MIN;
      const r: MedicineReturnRow = {
        id: rng.uuid(),
        number: nextNumber("medicineReturn"),
        dispensation_id: d.id,
        invoice_id: inv.id,
        lines: [{ dispensation_item_id: line.id, quantity: 7, unit_price: line.unit_price, amount: money(cents(line.unit_price) * 7), resellable: true }],
        amount: money(cents(line.unit_price) * 7),
        reason: "Doctor changed the medicine the same evening",
        returned_by: PHARM,
        returned_at: iso(backMs),
      };
      db.medicineReturns.push(r);
      addMovement(byId(db.batches, line.batch_id)!, "returned", 7, null, r.number, PHARM, backMs);
      log(backMs, PHARM, "pharmacy.medicines_returned", "medicine_return", r.id, sale.buyer.id, { number: r.number, amount: r.amount });
    }
  }

  /* ------------------------------------------------- cash shifts */

  // Guide 3.9: every cash payment and cash refund sits in its taker's shift for the day.
  // Past days' shifts are closed (one came up short); today's are still open.
  const shiftFor = new Map<string, CashShiftRow>();
  const cashMoves = [
    ...db.payments.filter((p) => p.method === "cash").map((p) => ({ row: p as { cash_shift_id: Uuid | null }, by: p.received_by, at: p.received_at, cents: cents(p.amount) })),
    ...db.refunds.filter((r) => r.method === "cash").map((r) => ({ row: r as { cash_shift_id: Uuid | null }, by: r.refunded_by, at: r.refunded_at, cents: -cents(r.amount) })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  for (const m of cashMoves) {
    const day = dayOf(m.at);
    const key = `${m.by.id}|${day}`;
    let shift = shiftFor.get(key);
    if (!shift) {
      const opened = Math.max(at(day, "08:00"), Date.parse(m.at) - rng.int(10, 40) * MIN);
      shift = {
        id: rng.uuid(),
        number: "",
        cashier: m.by,
        opening_float: m.by.id === FRONT.id ? "2000.00" : "500.00",
        opened_at: iso(opened),
        closing: null,
      };
      shiftFor.set(key, shift);
      db.cashShifts.push(shift);
    }
    m.row.cash_shift_id = shift.id;
  }
  db.cashShifts.sort((a, b) => a.opened_at.localeCompare(b.opened_at));
  // A drawer never goes below zero: the float covers the shift's lowest point.
  for (const shift of db.cashShifts) {
    let held = cents(shift.opening_float);
    let lowest = held;
    for (const m of cashMoves) {
      if (m.row.cash_shift_id !== shift.id) continue;
      held += m.cents;
      lowest = Math.min(lowest, held);
    }
    if (lowest < 0) shift.opening_float = money(cents(shift.opening_float) + Math.ceil(-lowest / 10000) * 10000);
  }
  let shortOnce = false;
  for (const shift of db.cashShifts) {
    shift.number = nextNumber("shift");
    const day = dayOf(shift.opened_at);
    if (day === T) continue;
    const moves = cashMoves.filter((m) => m.row.cash_shift_id === shift.id);
    const expected = cents(shift.opening_float) + moves.reduce((sum, m) => sum + m.cents, 0);
    const short: boolean = !shortOnce && daysBetween(day, T) <= 6 && rng.chance(0.5);
    shortOnce ||= short;
    const counted = short ? expected - 5000 : expected;
    const closedAt = Math.min(at(day, "20:00"), Date.parse(moves[moves.length - 1].at) + rng.int(20, 90) * MIN);
    shift.closing = {
      counted: money(counted),
      expected: money(expected),
      difference: money(counted - expected),
      reason: short ? "A 50 note is missing; checked the receipts twice" : null,
      closed_by: shift.cashier,
      closed_at: iso(closedAt),
    };
  }

  /* ---------------------------------------------------- vital signs */

  // The nurse takes a set at check-in for most visits of the last month; a few patients
  // have a trend worth reading (blood pressure coming down, weight), one reading was
  // withdrawn as taken on the wrong patient.
  {
    const ageOf = (pid: string) => ageOn(byId(db.patients, pid)!.date_of_birth) ?? 40;
    const visits = db.appointments
      .filter((a) => a.checked_in_at && a.queue_date >= addDays(T, -30) && Date.parse(a.checked_in_at) <= NOW)
      .sort((x, y) => x.checked_in_at!.localeCompare(y.checked_in_at!));
    const base = new Map<string, { sys: number; dia: number; wt: number; ht: number }>();
    let withdrawn = false;
    for (const a of visits) {
      if (rng.next() < 0.15) continue;
      const age = ageOf(a.patient_id);
      const child = age < 12;
      let b = base.get(a.patient_id);
      if (!b) {
        b = child
          ? { sys: 100, dia: 65, wt: 8 + age * 2.6, ht: 70 + age * 6 }
          : { sys: 118 + rng.int(0, 40), dia: 74 + rng.int(0, 20), wt: 52 + rng.int(0, 35), ht: 150 + rng.int(0, 30) };
        base.set(a.patient_id, b);
      } else if (b.sys > 135) {
        b.sys -= rng.int(3, 8);
        b.dia -= rng.int(1, 4);
      }
      const ms = Date.parse(a.checked_in_at!) + 4 * MIN;
      const row: VitalSignsRow = {
        id: rng.uuid(),
        patient_id: a.patient_id,
        appointment_id: a.id,
        measured_at: iso(ms),
        systolic_mmhg: b.sys + rng.int(-4, 4),
        diastolic_mmhg: b.dia + rng.int(-3, 3),
        pulse_bpm: (child ? 95 : 70) + rng.int(0, 22),
        respiratory_rate: (child ? 24 : 14) + rng.int(0, 6),
        temperature_c: Math.round((36.5 + rng.next() * (rng.next() < 0.2 ? 2.4 : 0.8)) * 10) / 10,
        spo2_percent: 95 + rng.int(0, 4),
        weight_kg: Math.round((b.wt + rng.next() - 0.5) * 10) / 10,
        height_cm: rng.next() < 0.4 ? Math.round(b.ht) : null,
        blood_glucose_mmol_l: rng.next() < 0.25 ? Math.round((5 + rng.next() * 6) * 10) / 10 : null,
        pain_score: rng.next() < 0.4 ? rng.int(0, 7) : null,
        withdrawal: null,
        recorded_by: NURSE,
        recorded_at: iso(ms + MIN),
      };
      if (!withdrawn && a.queue_date < T && rng.next() < 0.1) {
        withdrawn = true;
        row.withdrawal = { reason: "Taken on the wrong patient; recorded again on the right chart", withdrawn_by: NURSE, withdrawn_at: iso(ms + 20 * MIN) };
      }
      db.vitalSigns.push(row);
      log(ms + MIN, NURSE, "vitals.recorded", "vital_signs", row.id, a.patient_id, { appointment: a.id });
    }
  }

  /* --------------------------------------------------- texts sent */

  // Guide 3.2: reminders the server texts on its own, for patients with a phone who
  // didn't opt out. Most sent; one waiting to retry, one failed for good.
  {
    const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const dayText = (d: string) => {
      const [y, m, dd] = d.split("-").map(Number);
      return `${WD[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]} ${String(dd).padStart(2, "0")} ${MON[m - 1]}`;
    };
    const hospital = config.hospitalName;
    const textable = (pid: string) => {
      const p = byId(db.patients, pid);
      return p && p.phone && p.sms_reminders && !p.merged_into ? p : null;
    };
    let failedForGood = false;
    let retrying = false;
    const visits = db.appointments
      .filter((a) => a.start_at && a.queue_date >= addDays(T, -14) && a.queue_date <= addDays(T, 1) && a.status !== "cancelled")
      .sort((x, y) => x.start_at!.localeCompare(y.start_at!));
    for (const a of visits) {
      const p = textable(a.patient_id);
      if (!p) continue;
      const sendMs = Date.parse(a.start_at!) - 20 * HOUR;
      if (sendMs > NOW) continue;
      const doctor = byId(db.staff, a.doctor_id)!.full_name;
      const row: SmsRow = {
        id: rng.uuid(),
        patient_id: p.id,
        kind: "appointment_reminder",
        phone: p.phone!,
        text: `${hospital}: reminder of your appointment with ${doctor} on ${dayText(a.queue_date)}, ${a.start_at!.slice(11, 16)}. Please come 15 minutes early.`,
        status: "sent",
        error: null,
        attempts: 1,
        retry_at: null,
        created_at: iso(sendMs),
        sent_at: iso(sendMs + 4000),
      };
      if (!retrying && a.queue_date === addDays(T, 1)) {
        retrying = true;
        Object.assign(row, { status: "failed", error: "The SMS gateway timed out", attempts: 2, retry_at: iso(Math.max(NOW, sendMs) + 25 * MIN), sent_at: null });
      } else if (!failedForGood && a.queue_date < T && rng.next() < 0.08) {
        failedForGood = true;
        Object.assign(row, { status: "failed", error: "Number not reachable", attempts: 3, sent_at: null });
      }
      db.sms.push(row);
    }
    for (const c of db.consultations) {
      const date = c.versions[c.versions.length - 1].follow_up_date;
      if (!date || date < addDays(T, -14) || date > addDays(T, 1)) continue;
      const a = byId(db.appointments, c.appointment_id)!;
      const p = textable(a.patient_id);
      const sendMs = at(addDays(date, -1), "10:00");
      if (!p || sendMs > NOW) continue;
      db.sms.push({
        id: rng.uuid(),
        patient_id: p.id,
        kind: "follow_up_reminder",
        phone: p.phone!,
        text: `${hospital}: your doctor asked you to come back for a follow-up on ${dayText(date)}.`,
        status: "sent",
        error: null,
        attempts: 1,
        retry_at: null,
        created_at: iso(sendMs),
        sent_at: iso(sendMs + 3000),
      });
    }
  }

  /* ---------------------------------------- a duplicate to merge */

  // Patient 20 was registered again yesterday by the front desk (a new card), with an
  // allergy noted on the new record: the admin can merge it into the original.
  {
    const orig = patientNo(20);
    const dupAt = at(addDays(T, -1), "11:40");
    const twin: PatientRow = {
      ...orig,
      id: rng.uuid(),
      patient_number: nextNumber("patient"),
      national_id: null,
      email: null,
      address: null,
      created_at: iso(dupAt),
      updated_at: iso(dupAt),
      merged_into: null,
      merged_at: null,
      merged_by: null,
    };
    db.patients.push(twin);
    log(dupAt, FRONT, "patient.created", "patient", twin.id, twin.id, { patient_number: twin.patient_number });
    db.history.push({
      id: rng.uuid(),
      patient_id: twin.id,
      category: "allergy",
      created_at: iso(dupAt + 20 * MIN),
      versions: [
        {
          version: 1,
          title: "Latex",
          details: "Rash from gloves at another clinic",
          severity: "mild",
          status: "active",
          onset_date: null,
          recorded_by: NURSE,
          recorded_at: iso(dupAt + 20 * MIN),
          change_reason: null,
        },
      ],
    });
  }

  /* --------------------------------------------------- vaccinations */

  // Guide 3.2: the national under-5 schedule (with an age limit, so adults aren't charted
  // against it), a retired schedule for women, a retired vaccine. Under-5s have their
  // card doses copied in; one misses the second MR dose (overdue). A ten-week-old had
  // BCG and the 6-week doses here, so the 10-week ones are due.
  {
    const vaccine = (name: string, description: string, active = true) => {
      const v = { id: rng.uuid(), name, description, is_active: active };
      db.vaccines.push(v);
      return v.id;
    };
    const BCG = vaccine("BCG", "Tuberculosis, at birth");
    const PENTA = vaccine("Pentavalent (DPT-HepB-Hib)", "Diphtheria, tetanus, whooping cough, hepatitis B, Hib");
    const OPV = vaccine("bOPV", "Oral polio");
    const PCV = vaccine("PCV", "Pneumococcal conjugate");
    const IPV = vaccine("fIPV", "Inactivated polio, fractional dose");
    const MR = vaccine("MR", "Measles and rubella");
    const TD = vaccine("Td", "Tetanus and diphtheria");
    vaccine("Hepatitis B (adult)", "Three doses for adults at risk");
    vaccine("Measles (single)", "Replaced by MR", false);
    const dose = (vaccine_id: string, dose_number: number, due_age: number, due_age_unit: AgeStep, min?: number) => ({
      vaccine_id,
      dose_number,
      due_age,
      due_age_unit,
      min_days_after_previous: min ?? null,
    });
    const epi: VaccinationScheduleRow = {
      id: rng.uuid(),
      name: "EPI Bangladesh (under 5)",
      description: "The national Expanded Programme on Immunization for infants",
      sex: null,
      until_age: 5,
      until_age_unit: "years",
      is_active: true,
      doses: [
        dose(BCG, 1, 0, "days"),
        dose(PENTA, 1, 6, "weeks"),
        dose(OPV, 1, 6, "weeks"),
        dose(PCV, 1, 6, "weeks"),
        dose(IPV, 1, 6, "weeks"),
        dose(PENTA, 2, 10, "weeks", 28),
        dose(OPV, 2, 10, "weeks", 28),
        dose(PCV, 2, 10, "weeks", 28),
        dose(PENTA, 3, 14, "weeks", 28),
        dose(OPV, 3, 14, "weeks", 28),
        dose(IPV, 2, 14, "weeks", 28),
        dose(PCV, 3, 18, "weeks", 28),
        dose(MR, 1, 9, "months"),
        dose(MR, 2, 15, "months", 28),
      ],
    };
    db.vaccinationSchedules.push(epi, {
      id: rng.uuid(),
      name: "Td for women (15 to 49)",
      description: "Now given at the antenatal clinic instead",
      sex: "female",
      until_age: 50,
      until_age_unit: "years",
      is_active: false,
      doses: [dose(TD, 1, 15, "years"), dose(TD, 2, 15, "years", 28), dose(TD, 3, 15, "years", 180)],
    });

    const dueOf = (born: string, d: (typeof epi.doses)[number]) => {
      const [y, m, dd] = born.split("-").map(Number);
      if (d.due_age_unit === "days") return addDays(born, d.due_age);
      if (d.due_age_unit === "weeks") return addDays(born, d.due_age * 7);
      const total = m - 1 + d.due_age;
      return `${y + Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}-${String(Math.min(dd, 28)).padStart(2, "0")}`;
    };
    const give = (patientId: string, d: (typeof epi.doses)[number], on: string, here: boolean, by = NURSE) => {
      const row: ImmunizationRow = {
        id: rng.uuid(),
        patient_id: patientId,
        vaccine_id: d.vaccine_id,
        dose_number: d.dose_number,
        given_on: on,
        given_here: here,
        batch_number: here ? `${String.fromCharCode(65 + rng.int(0, 25))}${rng.int(1000, 9999)}` : null,
        site: here ? (d.vaccine_id === OPV ? "oral" : d.vaccine_id === BCG ? "left_arm" : rng.pick(["left_thigh", "right_thigh"] as const)) : null,
        appointment_id: null,
        notes: here ? null : "From the patient's EPI card",
        withdrawal: null,
        recorded_by: by,
        recorded_at: iso(at(here ? on : addDays(T, -rng.int(20, 200)), "10:30")),
      };
      db.immunizations.push(row);
      return row;
    };
    const fiveAgo = `${Number(T.slice(0, 4)) - 5}${T.slice(4)}`;
    const under5 = db.patients.filter((p) => !p.merged_into && p.date_of_birth && p.date_of_birth > fiveAgo);
    under5.forEach((p, i) => {
      for (const d of epi.doses) {
        const due = dueOf(p.date_of_birth!, d);
        if (due > addDays(T, -10)) continue;
        if (i === 0 && d.vaccine_id === MR && d.dose_number === 2) continue;
        give(p.id, d, addDays(due, rng.int(0, 9)), false);
      }
    });

    // The ten-week-old, registered at birth.
    const born = addDays(T, -71);
    const baby: PatientRow = {
      ...patientNo(38),
      id: rng.uuid(),
      patient_number: nextNumber("patient"),
      full_name: "Nafisa Rahman",
      sex: "female",
      date_of_birth: born,
      dob_is_estimated: false,
      blood_group: null,
      email: null,
      national_id: null,
      emergency_contact_name: "Shapla Rahman",
      emergency_contact_relationship: "Mother",
      created_at: iso(at(born, "14:10")),
      updated_at: iso(at(born, "14:10")),
      merged_into: null,
      merged_at: null,
      merged_by: null,
    };
    db.patients.push(baby);
    for (const d of epi.doses) {
      const due = dueOf(born, d);
      if (due > T || d.dose_number > 1) continue;
      give(baby.id, d, d.vaccine_id === BCG ? born : addDays(due, 1), true);
    }
    // A PCV 2 recorded on her by mistake (it was her cousin's), withdrawn by the nurse.
    const slip = give(baby.id, epi.doses.find((d) => d.vaccine_id === PCV && d.dose_number === 2)!, addDays(T, -2), true);
    slip.withdrawal = { reason: "Given to her cousin; recorded on the wrong chart", withdrawn_by: NURSE, withdrawn_at: iso(at(addDays(T, -2), "11:05")) };
  }

  /* ------------------------------------------------------- consents */

  // Guide 3.2: consents and refusals, as signed on paper. The first patient has a surgery
  // and anaesthesia consent; the second refused a transfusion; the third withdrew a
  // consent; a child's admission was signed by the mother; one record was entered in error.
  {
    const adults = db.patients.filter((p) => !p.merged_into && p.date_of_birth && p.date_of_birth < addDays(T, -18 * 366));
    const child = db.patients.find((p) => !p.merged_into && p.date_of_birth && p.date_of_birth > addDays(T, -12 * 366) && p.full_name !== "Nafisa Rahman");
    const consent = (
      patientId: string,
      day: string,
      time: string,
      fields: Partial<ConsentRow> & Pick<ConsentRow, "kind" | "procedure" | "decision">,
    ): ConsentRow => {
      const row: ConsentRow = {
        id: rng.uuid(),
        patient_id: patientId,
        risks_explained: null,
        signed_by: "patient",
        representative_name: null,
        representative_relationship: null,
        witness_name: null,
        explained_by_id: demo.row.id,
        signed_at: iso(at(day, time)),
        admission_id: null,
        appointment_id: null,
        withdrawal: null,
        recorded_by: NURSE,
        recorded_at: iso(at(day, time) + 10 * MIN),
        ...fields,
      };
      db.consents.push(row);
      return row;
    };
    const [a, b, c] = adults;
    if (a) {
      consent(a.id, addDays(T, -3), "09:40", {
        kind: "surgery",
        procedure: "Laparoscopic appendicectomy",
        decision: "granted",
        risks_explained: "Bleeding, infection, injury to the bowel, conversion to open surgery.",
        witness_name: "Rokeya Begum",
      });
      consent(a.id, addDays(T, -3), "09:50", {
        kind: "anaesthesia",
        procedure: "General anaesthesia for appendicectomy",
        decision: "granted",
        risks_explained: "Sore throat, nausea, rarely an allergic reaction.",
        witness_name: "Rokeya Begum",
      });
      // Entered on the wrong form: withdrawn by the nurse who recorded it.
      const slip = consent(a.id, addDays(T, -3), "09:45", { kind: "procedure", procedure: "Appendicectomy", decision: "granted" });
      slip.withdrawal = { entered_in_error: true, reason: "Recorded as a procedure; it is the surgery consent above", withdrawn_by: NURSE, withdrawn_at: iso(at(addDays(T, -3), "10:05")) };
    }
    if (b) {
      consent(b.id, addDays(T, -6), "15:20", {
        kind: "blood_transfusion",
        procedure: "Transfusion of two units of packed red cells",
        risks_explained: "Reactions to the blood, fever, rarely infection. Alternatives discussed.",
        decision: "refused",
        witness_name: "Abdul Karim",
      });
    }
    if (c) {
      const w = consent(c.id, addDays(T, -12), "11:00", {
        kind: "procedure",
        procedure: "Upper GI endoscopy",
        risks_explained: "Sore throat, rarely bleeding or a tear.",
        decision: "granted",
      });
      w.withdrawal = { entered_in_error: false, reason: "Decided to wait and try the medicines first", withdrawn_by: DEMO_DOC, withdrawn_at: iso(at(addDays(T, -11), "10:15")) };
    }
    if (child) {
      consent(child.id, addDays(T, -1), "18:30", {
        kind: "admission",
        procedure: "Admission to the children's ward for observation",
        decision: "granted",
        signed_by: "representative",
        representative_name: "Shahnaz Parvin",
        representative_relationship: "Mother",
      });
    }
  }

  /* ------------------------------------------------- births and deaths */

  // Guide 3.2: a mother with a baby born three days ago (one record cancelled for a
  // wrong weight and recorded again), and a patient who died yesterday in the emergency
  // department, certified by the demo doctor, with a booking still on the books.
  {
    const nurseStaff = db.staff.find((st) => st.staff_type === "nurse" && st.is_active);
    const mother = db.patients.find(
      (p) => !p.merged_into && p.sex === "female" && p.date_of_birth && p.date_of_birth < addDays(T, -20 * 366) && p.date_of_birth > addDays(T, -40 * 366),
    );
    if (mother) {
      const born = iso(at(addDays(T, -3), "04:25"));
      const birth = (weight: number, recordedAt: string): BirthRecordRow => {
        const row: BirthRecordRow = {
          id: rng.uuid(),
          number: nextNumber("birth"),
          patient_id: mother.id,
          born_at: born,
          outcome: "live_birth",
          sex: "male",
          weight_grams: weight,
          delivery_method: "vaginal",
          gestation_weeks: 39,
          birth_order: 1,
          baby_name: null,
          father_name: "Rafiqul Islam",
          attended_by_id: nurseStaff?.id ?? null,
          admission_id: null,
          notes: null,
          cancellation: null,
          recorded_by: NURSE,
          recorded_at: recordedAt,
        };
        db.births.push(row);
        return row;
      };
      const wrong = birth(3900, iso(at(addDays(T, -3), "05:10")));
      wrong.cancellation = { reason: "Weight entered as 3900 g; the baby weighed 2900 g", cancelled_by: NURSE, cancelled_at: iso(at(addDays(T, -3), "07:40")) };
      birth(2900, iso(at(addDays(T, -3), "07:45")));
    }
    const upcoming = new Set(db.appointments.filter((a) => a.status === "scheduled" && a.queue_date > T).map((a) => a.patient_id));
    const deceased = [...db.patients]
      .reverse()
      .find((p) => !p.merged_into && upcoming.has(p.id) && p.date_of_birth && p.date_of_birth < addDays(T, -60 * 366) && !db.consents.some((c) => c.patient_id === p.id));
    if (deceased) {
      db.deaths.push({
        id: rng.uuid(),
        number: nextNumber("death"),
        patient_id: deceased.id,
        died_at: iso(at(addDays(T, -1), "22:15")),
        place: "emergency",
        admission_id: null,
        immediate_cause: "Cardiogenic shock",
        due_to_1: "Acute anterior myocardial infarction",
        due_to_2: "Coronary artery disease",
        due_to_3: null,
        other_conditions: "Type 2 diabetes",
        manner: "natural",
        certified_by_id: demo.row.id,
        cancellation: null,
        recorded_by: DEMO_DOC,
        recorded_at: iso(at(addDays(T, -1), "23:00")),
      });
    }
  }

  /* ---------------------------------------------------- attachments */

  // Guide 3.2: files the first patient brought (the bytes are made up on download), and
  // one withdrawn: it was another patient's.
  {
    const p1 = db.patients[0];
    const file = (kind: AttachmentRow["kind"], title: string, docDay: string | null, filename: string, by: typeof NURSE, day: string, time: string): AttachmentRow => {
      const row: AttachmentRow = {
        id: rng.uuid(),
        patient_id: p1.id,
        kind,
        title,
        document_date: docDay,
        filename,
        content_type: "application/pdf",
        size_bytes: 180_000 + Math.floor(rng.next() * 400_000),
        sha256: Array.from({ length: 64 }, () => "0123456789abcdef"[Math.floor(rng.next() * 16)]).join(""),
        uploaded_by: by,
        uploaded_at: iso(at(day, time)),
        withdrawal: null,
      };
      db.attachments.push(row);
      return row;
    };
    file("outside_report", "CBC from City Lab", addDays(T, -9), "CBC_City_Lab.pdf", FRONT, addDays(T, -8), "10:20");
    file("discharge_summary", "Discharge summary, Square Hospital", addDays(T, -60), "discharge_square.pdf", FRONT, addDays(T, -8), "10:22");
    file("identity", "National ID card", null, "nid.pdf", FRONT, addDays(T, -30), "09:05");
    const wrong = file("outside_report", "Lipid profile from City Lab", addDays(T, -9), "lipid.pdf", FRONT, addDays(T, -8), "10:21");
    wrong.withdrawal = { reason: "Another patient's report (same surname)", withdrawn_by: NURSE, withdrawn_at: iso(at(addDays(T, -8), "11:00")) };
  }

  /* ------------------------------------------------------- laboratory */

  // Guide 3.0, 3.17: the lab's catalogue, its staff and orders in every state. The lab
  // technician (lab@) enters results; the pathologist (pathologist@) verifies them, never
  // her own. Dr Farhana Rahman ordered most of them, so her abnormal results list has some.
  {
    const tech = staffByName["Anwar Hossain"];
    const techUser = addUser("lab@demo.test", tech.full_name, "lab_technician");
    tech.user_id = techUser.id;
    tech.email = techUser.email;
    const pathUser = addUser("pathologist@demo.test", "Dr Kaniz Fatema", "pathologist");
    addStaff({
      full_name: "Dr Kaniz Fatema",
      staff_type: "other",
      employment_type: "full_time",
      designation: "Consultant Pathologist",
      phone: "+880 1811-064210",
      email: pathUser.email,
      department_id: null,
      hire_date: addDays(T, -900),
      is_active: true,
      user_id: pathUser.id,
      doctor: null,
    });
    const LAB = personRef(techUser);
    const PATH = personRef(pathUser);

    const createdAt = iso(at(addDays(T, -300), "10:00"));
    for (const fx of LAB_TESTS) {
      db.labTests.push({
        id: rng.uuid(),
        code: fx.code,
        name: fx.name,
        sample_type: fx.sample,
        service_id: serviceByCode(fx.service).id,
        parameters: fx.parameters.map((p, position) => ({
          id: rng.uuid(),
          position,
          name: p.name,
          unit: p.unit ?? null,
          kind: p.kind ?? "numeric",
          reference_low: p.low ?? null,
          reference_high: p.high ?? null,
          reference_text: p.text ?? null,
          ranges: (p.ranges ?? []).map((r) => ({
            sex: r.sex ?? null,
            age_unit: r.age_unit ?? "years",
            age_from: r.age_from ?? 0,
            age_to: r.age_to ?? null,
            reference_low: r.reference_low ?? null,
            reference_high: r.reference_high ?? null,
            reference_text: r.reference_text ?? null,
          })),
        })),
        is_active: true,
        created_at: createdAt,
      });
    }
    // A test the lab no longer does in house: greyed out in the catalogue, not orderable.
    const widal = { id: rng.uuid(), code: "LAB-WIDAL", name: "Widal test", category: "laboratory" as const, price: "450.00", doctor_id: null, department_id: null, doctor_share_percent: null, is_active: true };
    db.services.push(widal);
    db.labTests.push({
      id: rng.uuid(),
      code: "WIDAL",
      name: "Widal test",
      sample_type: "blood",
      service_id: widal.id,
      parameters: ["S. Typhi O", "S. Typhi H"].map((name, position) => ({
        id: rng.uuid(), position, name, unit: null, kind: "text" as const, reference_low: null, reference_high: null, reference_text: "Below 1:80", ranges: [],
      })),
      is_active: false,
      created_at: createdAt,
    });
    const testByCode = (code: string) => db.labTests.find((t) => t.code === code)!;

    const order = (input: {
      patient: PatientRow;
      consultation?: ConsultationRow;
      referredBy?: string;
      codes: string[];
      priority?: "routine" | "urgent";
      info?: string;
      atMs: number;
      orderedBy: PersonRef;
      bill?: boolean;
      pay?: boolean;
      /** A test cancelled before billing, so it isn't on the bill. */
      cancel?: { code: string; reason: string; by: PersonRef };
    }): LabOrderRow => {
      const appt = input.consultation ? byId(db.appointments, input.consultation.appointment_id)! : null;
      const o: LabOrderRow = {
        id: rng.uuid(),
        number: nextNumber("labOrder"),
        patient_id: input.patient.id,
        consultation_id: input.consultation?.id ?? null,
        admission_id: null,
        doctor_id: appt?.doctor_id ?? null,
        referred_by: input.referredBy ?? null,
        clinical_info: input.info ?? null,
        priority: input.priority ?? "routine",
        ordered_by: input.orderedBy,
        ordered_at: iso(input.atMs),
        invoice_id: null,
        items: input.codes.map((code, position) => ({
          id: rng.uuid(),
          position,
          lab_test_id: testByCode(code).id,
          status: "ordered",
          collected_at: null,
          collected_by: null,
          cancelled_at: null,
          cancelled_by: null,
          cancel_reason: null,
          rejections: [],
          versions: [],
        })),
      };
      db.labOrders.push(o);
      log(input.atMs, input.orderedBy, "lab_order.placed", "lab_order", o.id, o.patient_id, { number: o.number, tests: o.items.length, priority: o.priority });
      if (input.cancel) {
        const c = o.items.find((i) => i.lab_test_id === testByCode(input.cancel!.code).id)!;
        Object.assign(c, { status: "cancelled", cancelled_at: iso(input.atMs + 4 * MIN), cancelled_by: input.cancel.by, cancel_reason: input.cancel.reason });
      }
      if (input.bill !== false) {
        const billAt = input.atMs + 10 * MIN;
        const lines: NewLine[] = o.items.filter((i) => i.status !== "cancelled").map((i) => {
          const svc = byId(db.services, byId(db.labTests, i.lab_test_id)!.service_id)!;
          return { service_id: svc.id, medicine_id: null, description: svc.name, quantity: 1, unit_price: svc.price, category: svc.category };
        });
        const inv = createInvoice({ patient_id: o.patient_id, appointment_id: appt?.id ?? null, lines, issued_by: FRONT, at: billAt });
        o.invoice_id = inv.id;
        log(billAt, FRONT, "lab_order.billed", "lab_order", o.id, o.patient_id, { invoice: inv.number });
        if (input.pay !== false) recordPayment(inv, cents(inv.total), "card", null, FRONT, billAt + 2 * MIN);
      }
      return o;
    };
    const item = (o: LabOrderRow, code: string) => o.items.find((i) => i.lab_test_id === testByCode(code).id)!;
    const collect = (o: LabOrderRow, code: string, atMs: number) => {
      const i = item(o, code);
      i.status = "collected";
      i.collected_at = iso(atMs);
      i.collected_by = LAB;
    };
    const enter = (o: LabOrderRow, code: string, values: string[], atMs: number, by: PersonRef = LAB, extra: { comment?: string; reason?: string } = {}) => {
      const i = item(o, code);
      const test = byId(db.labTests, i.lab_test_id)!;
      const patient = byId(db.patients, o.patient_id)!;
      const day = dayOf(i.collected_at ?? o.ordered_at);
      i.versions.push({
        version: i.versions.length + 1,
        values: test.parameters.map((p, k) => labValueOf(p, values[k], patient, day)),
        comment: extra.comment ?? null,
        change_reason: extra.reason ?? null,
        recorded_by: by,
        recorded_at: iso(atMs),
        verification: null,
        acknowledgement: null,
      });
      i.status = "entered";
      log(atMs, by, "lab_result.entered", "lab_order_item", i.id, o.patient_id, { order: o.number, version: i.versions.length });
    };
    const verify = (o: LabOrderRow, code: string, atMs: number) => {
      const i = item(o, code);
      i.versions.at(-1)!.verification = { verified_by: PATH, verified_at: iso(atMs) };
      i.status = "verified";
      log(atMs, PATH, "lab_result.verified", "lab_order_item", i.id, o.patient_id, { order: o.number });
    };

    const mine = db.consultations
      .filter((c) => c.author_id === demo.user!.id)
      .map((c) => ({ c, a: byId(db.appointments, c.appointment_id)! }))
      .sort((x, y) => y.a.queue_date.localeCompare(x.a.queue_date));
    const onDay = (daysAgo: number) => mine.filter((x) => x.a.queue_date === addDays(T, -daysAgo));
    const pick = (from: number, to: number, skip = 0) => {
      const found = mine.filter((x) => x.a.queue_date <= addDays(T, -from) && x.a.queue_date >= addDays(T, -to));
      return found[skip] ?? found[0];
    };
    const time = (x: { a: AppointmentRow }, hhmm: string) => past(at(x.a.queue_date, hhmm), 30);

    // Abnormal and waiting for Dr Rahman: anaemia on a CBC three days ago.
    const anaemia = pick(2, 5);
    if (anaemia) {
      const o = order({ patient: byId(db.patients, anaemia.a.patient_id)!, consultation: anaemia.c, codes: ["CBC"], info: "Tiredness for a month, pale", atMs: time(anaemia, "10:40"), orderedBy: DEMO_DOC });
      collect(o, "CBC", time(anaemia, "11:05"));
      enter(o, "CBC", ["8.9", "6.2", "210", "28", "Microcytic hypochromic"], time(anaemia, "14:10"));
      verify(o, "CBC", time(anaemia, "15:30"));
    }
    // Abnormal and acknowledged: a high HbA1c ten days ago.
    const sugar = pick(8, 14);
    if (sugar) {
      const o = order({ patient: byId(db.patients, sugar.a.patient_id)!, consultation: sugar.c, codes: ["HBA1C", "FBS"], atMs: time(sugar, "11:00"), orderedBy: DEMO_DOC });
      collect(o, "HBA1C", time(sugar, "11:20"));
      collect(o, "FBS", time(sugar, "11:20"));
      enter(o, "HBA1C", ["7.8"], time(sugar, "15:00"));
      enter(o, "FBS", ["7.4"], time(sugar, "15:02"));
      verify(o, "HBA1C", time(sugar, "16:00"));
      verify(o, "FBS", time(sugar, "16:01"));
      for (const code of ["HBA1C", "FBS"]) {
        const v = item(o, code).versions.at(-1)!;
        v.acknowledgement = { acknowledged_by: DEMO_DOC, acknowledged_at: iso(at(addDays(sugar.a.queue_date, 1), "09:10")) };
      }
    }
    // Normal, and an amendment waiting for verification: clinicians still see version 1.
    const kidney = pick(4, 9, 1);
    if (kidney && kidney !== anaemia) {
      const o = order({ patient: byId(db.patients, kidney.a.patient_id)!, consultation: kidney.c, codes: ["CREAT", "LIPID"], atMs: time(kidney, "12:00"), orderedBy: DEMO_DOC });
      collect(o, "CREAT", time(kidney, "12:15"));
      collect(o, "LIPID", time(kidney, "12:15"));
      enter(o, "CREAT", ["72"], time(kidney, "16:00"));
      verify(o, "CREAT", time(kidney, "17:00"));
      enter(o, "LIPID", ["4.6", "1.3", "2.8", "1.4"], time(kidney, "16:05"));
      verify(o, "LIPID", time(kidney, "17:01"));
      enter(o, "CREAT", ["76"], at(addDays(T, -1), "10:30"), LAB, { reason: "Re-run on the analyser after calibration" });
    }

    // Today's worklist.
    const today0 = onDay(0);
    const todays = (k: number) => today0[k] ?? mine[k];
    // Urgent, billed, waiting for the samples.
    const dengue = todays(0);
    if (dengue) {
      order({ patient: byId(db.patients, dengue.a.patient_id)!, consultation: dengue.c, codes: ["NS1", "CBC"], priority: "urgent", info: "Fever for 3 days, platelets?", atMs: past(NOW - 50 * MIN, 50), orderedBy: DEMO_DOC });
    }
    // Sample in, waiting for results.
    const urine = todays(1);
    if (urine && urine !== dengue) {
      const o = order({ patient: byId(db.patients, urine.a.patient_id)!, consultation: urine.c, codes: ["URINE-RE"], info: "Burning on passing urine", atMs: past(NOW - 3 * HOUR, 180), orderedBy: DEMO_DOC });
      collect(o, "URINE-RE", past(NOW - 2 * HOUR, 120));
    }
    // Entered by the technician, waiting for the pathologist.
    const lipid = todays(2);
    if (lipid && lipid !== urine && lipid !== dengue) {
      const o = order({ patient: byId(db.patients, lipid.a.patient_id)!, consultation: lipid.c, codes: ["LIPID", "FBS"], atMs: past(NOW - 5 * HOUR, 300), orderedBy: DEMO_DOC });
      collect(o, "LIPID", past(NOW - 290 * MIN, 290));
      collect(o, "FBS", past(NOW - 290 * MIN, 290));
      enter(o, "LIPID", ["6.1", "0.9", "4.0", "2.3"], past(NOW - 60 * MIN, 60));
      enter(o, "FBS", ["5.2"], past(NOW - 58 * MIN, 58));
    }
    // Not billed yet: the front desk bills it before the lab can take the sample.
    const unbilled = pick(0, 1, 3);
    if (unbilled) {
      order({ patient: byId(db.patients, unbilled.a.patient_id)!, consultation: unbilled.c, codes: ["CBC"], atMs: past(NOW - 40 * MIN, 40), orderedBy: DEMO_DOC, bill: false });
    }
    // A clotted sample, rejected: back to waiting for a new one.
    const clotted = pick(1, 2);
    if (clotted) {
      const o = order({ patient: byId(db.patients, clotted.a.patient_id)!, consultation: clotted.c, codes: ["CBC", "CREAT"], atMs: time(clotted, "11:30"), orderedBy: DEMO_DOC });
      collect(o, "CBC", time(clotted, "11:50"));
      collect(o, "CREAT", time(clotted, "11:50"));
      const i = item(o, "CBC");
      i.rejections.push({ reason: "Clotted sample", collected_at: i.collected_at!, collected_by: LAB, rejected_by: LAB, rejected_at: iso(time(clotted, "13:15")) });
      i.status = "ordered";
      i.collected_at = null;
      i.collected_by = null;
      enter(o, "CREAT", ["131"], time(clotted, "15:40"));
      verify(o, "CREAT", time(clotted, "16:20"));
    }
    // An outside doctor's paper at the front desk: billed, sample in.
    const walkIn = db.patients.find((p) => p.date_of_birth && !p.merged_into && !db.labOrders.some((o) => o.patient_id === p.id) && p.sex === "female");
    if (walkIn) {
      const o = order({
        patient: walkIn,
        referredBy: "Dr A. Haque, Green Life Clinic",
        codes: ["FBS", "HBA1C", "LIPID"],
        atMs: past(NOW - 90 * MIN, 90),
        orderedBy: FRONT,
        cancel: { code: "LIPID", reason: "Patient had eaten; will come back fasting", by: FRONT },
      });
      collect(o, "FBS", past(NOW - 70 * MIN, 70));
      collect(o, "HBA1C", past(NOW - 70 * MIN, 70));
    }
  }

  /* --------------------------------------------------------- imaging */

  // Guide 3.16: the imaging catalogue, its staff and orders in every state. The
  // radiographer (radiographer@) does the exams and drafts reports; the radiologist
  // (radiologist@, a doctor, so she can sign) writes and signs them.
  {
    const rgUser = addUser("radiographer@demo.test", "Rafiq Uddin", "radiographer");
    addStaff({
      full_name: "Rafiq Uddin",
      staff_type: "other",
      employment_type: "full_time",
      designation: "Radiographer",
      phone: "+880 1811-064230",
      email: rgUser.email,
      department_id: null,
      hire_date: addDays(T, -700),
      is_active: true,
      user_id: rgUser.id,
      doctor: null,
    });
    const radUser = addUser("radiologist@demo.test", "Dr Shirin Akter", "radiologist");
    const radStaff = addStaff({
      full_name: "Dr Shirin Akter",
      staff_type: "doctor",
      employment_type: "full_time",
      designation: "Consultant Radiologist",
      phone: "+880 1811-064240",
      email: radUser.email,
      department_id: null,
      hire_date: addDays(T, -1500),
      is_active: true,
      user_id: radUser.id,
      doctor: {
        medical_registration_number: "A-41877",
        qualifications: "MBBS, FCPS (Radiology & Imaging)",
        bio: "Reports X-ray, ultrasound and CT.",
        specialization_ids: [],
        department_ids: [],
      },
    });
    const RG = personRef(rgUser);
    const RAD = personRef(radUser);
    const radSummary = { id: radStaff.id, employee_number: radStaff.employee_number, full_name: radStaff.full_name };

    const addService = (code: string, name: string, price: string, active = true) => {
      const s = { id: rng.uuid(), code, name, category: "imaging" as const, price, doctor_id: null, department_id: null, doctor_share_percent: null, is_active: active };
      db.services.push(s);
      return s;
    };
    const ctHead = addService("IMG-CT-HEAD", "CT head (plain)", "4500.00");
    const skull = addService("IMG-XR-SKULL", "X-ray skull AP/lateral", "650.00");
    const createdAt = iso(at(addDays(T, -300), "10:00"));
    const exam = (code: string, name: string, modality: ImagingExamRow["modality"], serviceId: string, extra: Partial<ImagingExamRow> = {}): ImagingExamRow => {
      const e: ImagingExamRow = {
        id: rng.uuid(),
        code,
        name,
        modality,
        sided: false,
        uses_radiation: modality === "xray" || modality === "ct",
        preparation: null,
        service_id: serviceId,
        is_active: true,
        created_at: createdAt,
        ...extra,
      };
      db.imagingExams.push(e);
      return e;
    };
    const XR_CHEST = exam("XR-CHEST", "X-ray chest PA view", "xray", serviceByCode("IMG-XR-CHEST").id);
    const XR_KNEE = exam("XR-KNEE", "X-ray knee AP and lateral", "xray", serviceByCode("IMG-XR-KNEE").id, { sided: true });
    const USG_ABD = exam("USG-ABD", "Ultrasound whole abdomen", "ultrasound", serviceByCode("IMG-USG-ABD").id, {
      preparation: "Fast for 6 hours before the scan, and come with a full bladder (drink 4 glasses of water an hour before).",
    });
    exam("ECHO", "Echocardiography", "ultrasound", serviceByCode("CARD-ECHO").id, { preparation: "No preparation needed." });
    const CT_HEAD = exam("CT-HEAD", "CT head (plain)", "ct", ctHead.id, { preparation: "Remove hairpins, earrings and anything metal." });
    // No longer done here: greyed out in the catalogue, not orderable.
    exam("XR-SKULL", "X-ray skull AP and lateral", "xray", skull.id, { is_active: false });

    const order = (input: {
      patient: PatientRow;
      consultation?: ConsultationRow;
      referredBy?: string;
      exams: [ImagingExamRow, BodySide | null][];
      priority?: "routine" | "urgent";
      info?: string;
      atMs: number;
      orderedBy: PersonRef;
      bill?: boolean;
      cancel?: { code: string; reason: string; by: PersonRef };
    }): ImagingOrderRow => {
      const appt = input.consultation ? byId(db.appointments, input.consultation.appointment_id)! : null;
      const o: ImagingOrderRow = {
        id: rng.uuid(),
        number: nextNumber("imagingOrder"),
        patient_id: input.patient.id,
        consultation_id: input.consultation?.id ?? null,
        admission_id: null,
        doctor_id: appt?.doctor_id ?? null,
        referred_by: input.referredBy ?? null,
        clinical_info: input.info ?? null,
        priority: input.priority ?? "routine",
        ordered_by: input.orderedBy,
        ordered_at: iso(input.atMs),
        invoice_id: null,
        items: input.exams.map(([e, side], position) => ({
          id: rng.uuid(),
          position,
          exam_id: e.id,
          exam_name: e.name,
          side,
          status: "ordered",
          performed_at: null,
          performed_by: null,
          pregnancy_checked: false,
          cancelled_at: null,
          cancelled_by: null,
          cancel_reason: null,
          versions: [],
        })),
      };
      db.imagingOrders.push(o);
      log(input.atMs, input.orderedBy, "imaging_order.placed", "imaging_order", o.id, o.patient_id, { number: o.number, exams: o.items.length, priority: o.priority });
      if (input.cancel) {
        const c = o.items.find((i) => byId(db.imagingExams, i.exam_id)!.code === input.cancel!.code)!;
        Object.assign(c, { status: "cancelled", cancelled_at: iso(input.atMs + 4 * MIN), cancelled_by: input.cancel.by, cancel_reason: input.cancel.reason });
      }
      if (input.bill !== false) {
        const billAt = input.atMs + 10 * MIN;
        const lines: NewLine[] = o.items.filter((i) => i.status !== "cancelled").map((i) => {
          const svc = byId(db.services, byId(db.imagingExams, i.exam_id)!.service_id)!;
          return { service_id: svc.id, medicine_id: null, description: svc.name, quantity: 1, unit_price: svc.price, category: svc.category };
        });
        const inv = createInvoice({ patient_id: o.patient_id, appointment_id: appt?.id ?? null, lines, issued_by: FRONT, at: billAt });
        o.invoice_id = inv.id;
        log(billAt, FRONT, "imaging_order.billed", "imaging_order", o.id, o.patient_id, { invoice: inv.number });
        recordPayment(inv, cents(inv.total), "cash", null, FRONT, billAt + 2 * MIN);
      }
      return o;
    };
    const item = (o: ImagingOrderRow, k = 0) => o.items[k];
    const perform = (o: ImagingOrderRow, k: number, atMs: number) => {
      const i = item(o, k);
      const e = byId(db.imagingExams, i.exam_id)!;
      const p = byId(db.patients, o.patient_id)!;
      const age = p.date_of_birth ? Math.floor(daysBetween(p.date_of_birth, dayOf(atMs)) / 365.25) : null;
      Object.assign(i, {
        status: "performed",
        performed_at: iso(atMs),
        performed_by: RG,
        pregnancy_checked: e.uses_radiation && p.sex !== "male" && (age == null || (age >= 5 && age <= 60)),
      });
      log(atMs, RG, "imaging_order.performed", "imaging_order", o.id, o.patient_id, { items: [i.id] });
    };
    const report = (o: ImagingOrderRow, k: number, findings: string, impression: string, atMs: number, by: PersonRef, extra: { urgent?: boolean; reason?: string } = {}) => {
      const i = item(o, k);
      const prev = i.versions.at(-1);
      i.versions.push({
        version: i.versions.length + 1,
        findings,
        impression,
        urgent_finding: extra.urgent ?? prev?.urgent_finding ?? false,
        change_reason: extra.reason ?? null,
        recorded_by: by,
        recorded_at: iso(atMs),
        signature: null,
        acknowledgement: null,
      });
      i.status = "reported";
      log(atMs, by, "imaging_report.written", "imaging_order_item", i.id, o.patient_id, { order: o.number, version: i.versions.length });
    };
    const sign = (o: ImagingOrderRow, k: number, atMs: number) => {
      const i = item(o, k);
      i.versions.at(-1)!.signature = { doctor: radSummary, signed_by: RAD, signed_at: iso(atMs) };
      i.status = "signed";
      log(atMs, RAD, "imaging_report.signed", "imaging_order_item", i.id, o.patient_id, { order: o.number });
    };

    const mine = db.consultations
      .filter((c) => c.author_id === demo.user!.id)
      .map((c) => ({ c, a: byId(db.appointments, c.appointment_id)! }))
      .sort((x, y) => y.a.queue_date.localeCompare(x.a.queue_date));
    const taken = new Set<string>();
    const pick = (from: number, to: number, fits: (p: PatientRow) => boolean = () => true) => {
      const found = mine.find(
        (x) => x.a.queue_date <= addDays(T, -from) && x.a.queue_date >= addDays(T, -to) && !taken.has(x.c.id) && fits(byId(db.patients, x.a.patient_id)!),
      );
      if (found) taken.add(found.c.id);
      return found;
    };
    const time = (x: { a: AppointmentRow }, hhmm: string) => past(at(x.a.queue_date, hhmm), 30);
    const patientOf = (x: { a: AppointmentRow }) => byId(db.patients, x.a.patient_id)!;
    const ofChildbearingAge = (p: PatientRow) => p.sex === "female" && !!p.date_of_birth && daysBetween(p.date_of_birth, T) / 365.25 >= 18 && daysBetween(p.date_of_birth, T) / 365.25 <= 45;

    // Signed with an urgent finding Dr Rahman hasn't acknowledged yet.
    const chest = pick(2, 6);
    if (chest) {
      const o = order({ patient: patientOf(chest), consultation: chest.c, exams: [[XR_CHEST, null]], info: "Cough and fever for 10 days, crackles right base", atMs: time(chest, "10:20"), orderedBy: DEMO_DOC });
      perform(o, 0, time(chest, "11:00"));
      report(o, 0, "Patchy consolidation in the right lower zone with air bronchograms.\nNo pleural effusion. Heart size is normal.\nBony thorax intact.", "Right lower lobe consolidation, likely pneumonia. Suggest clinical correlation and follow-up film after treatment.", time(chest, "13:00"), RAD, { urgent: true });
      sign(o, 0, time(chest, "13:05"));
    }
    // Signed and normal: an abdominal ultrasound last week.
    const abdomen = pick(6, 14);
    if (abdomen) {
      const o = order({ patient: patientOf(abdomen), consultation: abdomen.c, exams: [[USG_ABD, null]], info: "Upper abdominal pain after meals", atMs: time(abdomen, "11:10"), orderedBy: DEMO_DOC });
      perform(o, 0, time(abdomen, "15:30"));
      report(o, 0, "Liver normal in size with smooth outline and normal echotexture.\nGallbladder well distended; no calculus. CBD not dilated.\nPancreas, spleen and both kidneys normal.\nNo free fluid.", "Normal ultrasound of the whole abdomen.", time(abdomen, "16:10"), RG);
      sign(o, 0, at(addDays(abdomen.a.queue_date, 1), "09:30"));
    }
    // Signed, then an amendment waiting for signature: clinicians still see version 1.
    const knee = pick(3, 10);
    if (knee) {
      const o = order({ patient: patientOf(knee), consultation: knee.c, exams: [[XR_KNEE, "left"]], info: "Knee pain on climbing stairs", atMs: time(knee, "12:00"), orderedBy: DEMO_DOC });
      perform(o, 0, time(knee, "12:30"));
      report(o, 0, "Mild narrowing of the medial joint space. Small marginal osteophytes.\nNo fracture or dislocation.", "Early osteoarthritis of the left knee.", time(knee, "14:00"), RAD);
      sign(o, 0, time(knee, "14:02"));
      report(o, 0, "Mild narrowing of the medial joint space. Small marginal osteophytes.\nSmall suprapatellar effusion.\nNo fracture or dislocation.", "Early osteoarthritis of the left knee with a small effusion.", at(addDays(T, -1), "11:00"), RAD, { reason: "Effusion missed on the first read" });
    }

    // Today's worklist.
    // Billed, waiting for the exam: a woman of childbearing age, so the pregnancy question.
    const pregnancy = pick(0, 2, ofChildbearingAge) ?? null;
    const pregnancyPatient = pregnancy ? patientOf(pregnancy) : db.patients.find((p) => !p.merged_into && ofChildbearingAge(p))!;
    order({
      patient: pregnancyPatient,
      consultation: pregnancy?.c,
      referredBy: pregnancy ? undefined : "Dr M. Rahim, Square Hospital",
      exams: [[XR_CHEST, null]],
      priority: "urgent",
      info: "Sudden breathlessness, rule out pneumothorax",
      atMs: past(NOW - 35 * MIN, 35),
      orderedBy: pregnancy ? DEMO_DOC : FRONT,
    });
    // Done, waiting for a report.
    const done = pick(0, 1);
    if (done) {
      const o = order({ patient: patientOf(done), consultation: done.c, exams: [[XR_KNEE, "right"]], info: "Twisted knee playing football", atMs: past(NOW - 3 * HOUR, 180), orderedBy: DEMO_DOC });
      perform(o, 0, past(NOW - 150 * MIN, 150));
    }
    // A draft by the radiographer, waiting for the radiologist's signature.
    const head = pick(0, 2);
    if (head) {
      const o = order({ patient: patientOf(head), consultation: head.c, exams: [[CT_HEAD, null]], priority: "urgent", info: "Headache and vomiting since morning", atMs: past(NOW - 4 * HOUR, 240), orderedBy: DEMO_DOC });
      perform(o, 0, past(NOW - 200 * MIN, 200));
      report(o, 0, "No intracranial haemorrhage, mass or midline shift.\nVentricles and sulci normal for age.\nNo fracture.", "Normal non-contrast CT head.", past(NOW - 90 * MIN, 90), RG);
    }
    // Not billed yet: the patient needs to pay before the scan.
    const unbilled = pick(0, 3);
    if (unbilled) {
      order({ patient: patientOf(unbilled), consultation: unbilled.c, exams: [[USG_ABD, null]], info: "Right upper quadrant pain", atMs: past(NOW - 25 * MIN, 25), orderedBy: DEMO_DOC, bill: false });
    }
    // An outside doctor's paper at the front desk, one exam cancelled before billing.
    const walkIn = db.patients.find((p) => p.sex === "male" && !p.merged_into && !db.imagingOrders.some((o) => o.patient_id === p.id));
    if (walkIn) {
      order({
        patient: walkIn,
        referredBy: "Dr S. Karim, Popular Diagnostic",
        exams: [[XR_KNEE, "right"], [XR_CHEST, null]],
        atMs: past(NOW - 70 * MIN, 70),
        orderedBy: FRONT,
        cancel: { code: "XR-CHEST", reason: "Had a chest X-ray last week elsewhere", by: FRONT },
      });
    }
  }

  /* ------------------------------------------------- credit notes */

  // Lowered by the accountant on bills the front desk issued (guide 3.9: never your own).
  const owedOn = (inv: InvoiceRow) => {
    const f = invoiceFigures(inv);
    return cents(inv.total) - f.credited - f.net;
  };
  const lowerable = db.invoices.filter(
    (i) => !i.void && i.issued_by.id === FRONT.id && !i.items.some((l) => l.medicine_id) && !i.dispensation_id,
  );
  const note = (inv: InvoiceRow, kind: CreditKind, amountCents: number, reason: string, atMs: number) => {
    const n: CreditNoteRow = {
      id: rng.uuid(),
      number: nextNumber("creditNote"),
      invoice_id: inv.id,
      invoice_item_id: null,
      kind,
      amount: money(amountCents),
      reason,
      issued_by: ACCOUNTS,
      issued_at: iso(atMs),
      cancellation: null,
      patient_id: inv.patient_id,
    };
    db.creditNotes.push(n);
    log(atMs, ACCOUNTS, "credit_note.issued", "credit_note", n.id, inv.patient_id, { number: n.number, invoice: inv.number, kind, amount: n.amount });
    return n;
  };
  const daysOld = (inv: InvoiceRow) => daysBetween(dayOf(inv.issued_at), T);
  const badDebt = lowerable.find((i) => daysOld(i) >= 20 && owedOn(i) > 0 && owedOn(i) === cents(i.total) - invoiceFigures(i).credited);
  if (badDebt) note(badDebt, "written_off", owedOn(badDebt), "Patient can't pay; the manager agreed to write it off", at(addDays(T, -3), "12:30"));
  const mistaken = lowerable.find((i) => daysOld(i) >= 3 && daysOld(i) <= 10 && owedOn(i) >= 30000);
  if (mistaken) {
    const n = note(mistaken, "correction", 30000, "Billed an ECG that wasn't done", at(addDays(T, -2), "11:05"));
    n.cancellation = { reason: "The ECG was done after all; found the tracing", cancelled_by: MANAGER, cancelled_at: iso(at(addDays(T, -2), "15:40")) };
  }
  const goodwill = lowerable.find((i) => i !== mistaken && daysOld(i) >= 2 && daysOld(i) <= 6 && owedOn(i) >= 20000);
  if (goodwill) note(goodwill, "discount", 10000, "Goodwill: waited over two hours past the booked time", at(addDays(T, -1), "16:10"));

  /* ------------------------------------------------------- inpatient */

  // Guide 3.15: three wards (one closed), and stays in every state: patients in bed now
  // (one of them moved to a cabin), one discharged and one admitted by mistake. Last, and
  // with its own randomness, so nothing above shifts: every invoice issued during a stay
  // belongs to it.
  {
    const wrng = seededRandom(31_500);
    const openedAt = iso(at(addDays(T, -300), "09:00"));
    const ward = (name: string, active = true): WardRow => {
      const w: WardRow = { id: wrng.uuid(), name, is_active: active, created_at: openedAt, updated_at: openedAt };
      db.wards.push(w);
      return w;
    };
    const bed = (w: WardRow, label: string, service: string, active = true): BedRow => {
      const b: BedRow = { id: wrng.uuid(), ward_id: w.id, label, service_id: serviceByCode(service).id, is_active: active };
      db.beds.push(b);
      return b;
    };
    const maleWard = ward("Male ward");
    const femaleWard = ward("Female ward");
    const cabins = ward("Cabins");
    const oldWard = ward("Isolation ward", false);
    const M = ["M-01", "M-02", "M-03", "M-04", "M-05", "M-06"].map((l) => bed(maleWard, l, "BED-GEN", l !== "M-06"));
    const F = ["F-01", "F-02", "F-03", "F-04", "F-05"].map((l) => bed(femaleWard, l, "BED-GEN"));
    const C = ["Cabin 1", "Cabin 2", "Cabin 3"].map((l) => bed(cabins, l, "BED-CAB"));
    bed(oldWard, "I-01", "BED-GEN");

    const busyToday = new Set(db.appointments.filter((a) => a.queue_date === T).map((a) => a.patient_id));
    const usedPatients = new Set<string>();
    const adult = (sex: "male" | "female", fits: (p: PatientRow) => boolean = () => true) => {
      const p = db.patients.find(
        (x) =>
          x.sex === sex &&
          !x.merged_into &&
          !!x.date_of_birth &&
          x.date_of_birth < addDays(T, -18 * 366) &&
          x.created_at < iso(at(addDays(T, -20), "00:00")) &&
          !busyToday.has(x.id) &&
          !usedPatients.has(x.id) &&
          !db.deaths.some((d) => d.patient_id === x.id && !d.cancellation) &&
          fits(x),
      )!;
      usedPatients.add(p.id);
      return p;
    };
    const admit = (p: PatientRow, doctorId: string, b: BedRow, atMs: number): AdmissionRow => {
      usedPatients.add(p.id);
      const a: AdmissionRow = {
        id: wrng.uuid(),
        number: nextNumber("admission"),
        status: "admitted",
        patient_id: p.id,
        doctor_id: doctorId,
        admitted_at: iso(atMs),
        admitted_by: FRONT,
        discharged_at: null,
        discharged_by: null,
        outcome: null,
        cancelled_at: null,
        cancelled_by: null,
        stays: [{ bed_id: b.id, started_at: iso(atMs), ended_at: null, started_by: FRONT }],
        deposits: [],
        deposit_refunds: [],
        notes: [],
        fluids: [],
        orders: [],
        summary: null,
      };
      db.admissions.push(a);
      log(atMs, FRONT, "admission.admitted", "admission", a.id, p.id, { number: a.number });
      return a;
    };
    const move = (a: AdmissionRow, b: BedRow, atMs: number) => {
      a.stays.at(-1)!.ended_at = iso(atMs);
      a.stays.push({ bed_id: b.id, started_at: iso(atMs), ended_at: null, started_by: NURSE });
      log(atMs, NURSE, "admission.moved", "admission", a.id, a.patient_id, {});
    };
    const colleague = doctors[1].row.id;

    const birth = db.births.find((b) => !b.cancellation);
    if (birth) busyToday.add(birth.patient_id);

    // Card and mobile deposits need no drawer; cash goes into today's open shift, if there is one.
    const deposit = (a: AdmissionRow, amount: string, method: "cash" | "card" | "mobile_banking", reference: string | null, atMs: number) => {
      const shift = db.cashShifts.find((x) => x.cashier.id === FRONT.id && !x.closing && Date.parse(x.opened_at) <= atMs);
      if (method === "cash" && !shift) return;
      const d = { id: wrng.uuid(), number: nextNumber("deposit"), amount, method, reference, cash_shift_id: method === "cash" ? shift!.id : null, received_by: FRONT, received_at: iso(atMs) };
      a.deposits.push(d);
      log(atMs, FRONT, "deposit.received", "admission_deposit", d.id, a.patient_id, { number: d.number, admission: a.number, amount });
    };

    // Discharged five days ago with the bed days billed and more deposit than they cost:
    // the billing desk has yet to settle it and give the rest back.
    const home = admit(adult("male"), demo.row.id, M[0], at(addDays(T, -9), "11:20"));
    {
      const leftAt = at(addDays(T, -5), "12:10");
      home.stays[0].ended_at = iso(leftAt);
      const lines: NewLine[] = bedDays(home, iso(leftAt)).map(({ bed_id, days }) => {
        const b = byId(db.beds, bed_id)!;
        const svc = byId(db.services, b.service_id)!;
        return { service_id: svc.id, medicine_id: null, description: `${svc.name}, bed ${b.label}`, quantity: days, unit_price: svc.price, category: svc.category };
      });
      deposit(home, "6000.00", "card", "SLIP-20931", at(addDays(T, -9), "11:35"));
      createInvoice({ patient_id: home.patient_id, appointment_id: null, admission_id: home.id, lines, issued_by: FRONT, at: leftAt });
      Object.assign(home, { status: "discharged", discharged_at: iso(leftAt), discharged_by: FRONT, outcome: "recovered" });
      log(leftAt, FRONT, "admission.discharged", "admission", home.id, home.patient_id, { outcome: "recovered" });
    }

    // The mother of the baby born three days ago, still in the female ward.
    if (birth && !usedPatients.has(birth.patient_id)) {
      const a = admit(byId(db.patients, birth.patient_id)!, colleague, F[0], at(addDays(T, -4), "21:40"));
      for (const b of db.births) if (b.patient_id === birth.patient_id) b.admission_id = a.id;
    }
    // In for pneumonia under Dr Rahman, moved to a cabin after two days.
    const pneumonia = admit(adult("male"), demo.row.id, M[1], at(addDays(T, -3), "10:15"));
    deposit(pneumonia, "5000.00", "mobile_banking", "BKH7Q2M4", at(addDays(T, -3), "10:30"));
    {
      const svc = serviceByCode("PROC-NEB");
      const line: NewLine = { service_id: svc.id, medicine_id: null, description: svc.name, quantity: 4, unit_price: svc.price, category: svc.category };
      createInvoice({ patient_id: pneumonia.patient_id, appointment_id: null, admission_id: pneumonia.id, lines: [line], issued_by: FRONT, at: at(addDays(T, -2), "12:20") });
    }
    move(pneumonia, C[0], at(addDays(T, -1), "16:30"));
    admit(adult("female"), demo.row.id, F[2], at(addDays(T, -1), "18:05"));
    const today3h = admit(adult("male"), colleague, M[2], past(NOW - 3 * HOUR, 180));
    deposit(today3h, "3000.00", "cash", null, past(NOW - 170 * MIN, 170));

    // Ward care on the pneumonia stay: rounds, nursing notes (one corrected) and fluids
    // (one withdrawn), today's still running.
    {
      const note = (kind: "round" | "nursing", text: string, atMs: number, corrects: string | null = null) => {
        const n = { id: wrng.uuid(), kind, text, corrects_note_id: corrects, author: kind === "round" ? DEMO_DOC : NURSE, written_at: iso(atMs) };
        pneumonia.notes.push(n);
        log(atMs, n.author, "ward_note.written", "ward_note", n.id, pneumonia.patient_id, { kind });
        return n.id;
      };
      const fluid = (kind: FluidKind, volume: number, atMs: number, text: string | null = null) => {
        const f = { id: wrng.uuid(), kind, volume_ml: volume, measured_at: iso(atMs), note: text, recorded_by: NURSE, recorded_at: iso(atMs + 3 * MIN), withdrawal: null as { reason: string; withdrawn_by: PersonRef; withdrawn_at: string } | null };
        pneumonia.fluids.push(f);
        return f;
      };
      const D3 = addDays(T, -3), D2 = addDays(T, -2), D1 = addDays(T, -1);
      note("round", "Febrile, crackles at the right base, SpO2 91% on air.\nStart IV antibiotics and oxygen 2 L/min. Chest film today.", at(D3, "11:10"));
      note("nursing", "Settled in bed M-02. Oxygen by nasal prongs, IV cannula in the left forearm.", at(D3, "11:45"));
      note("round", "Fever coming down. Continue IV antibiotics; encourage fluids by mouth.", at(D2, "09:30"));
      const wrongArm = note("nursing", "Cannula changed, now in the left hand.", at(D2, "18:20"));
      note("nursing", "Cannula changed, now in the right hand.", at(D2, "18:40"), wrongArm);
      note("round", "Afebrile for 24 hours, off oxygen. Switch to tablets tomorrow if well.", at(D1, "09:15"));
      note("nursing", "Moved to Cabin 1, walking to the bathroom without help.", at(D1, "16:50"));
      for (const day of [D3, D2, D1]) {
        fluid("intravenous", 1000, at(day, "14:00"), "Normal saline");
        fluid("oral", day === D3 ? 450 : 900, at(day, "18:00"));
        fluid("urine", day === D3 ? 700 : 1100, at(day, "21:00"));
      }
      const mistake = fluid("urine", 3500, at(D1, "21:30"));
      mistake.withdrawal = { reason: "Typed 3500 instead of 350", withdrawn_by: NURSE, withdrawn_at: iso(at(D1, "21:40")) };
      fluid("urine", 350, at(D1, "21:32"));
      if (NOW > at(T, "07:30")) {
        fluid("oral", 300, at(T, "07:00"));
        fluid("urine", 400, at(T, "07:15"));
      }
    }

    // The medicine chart: IV antibiotic running, a painkiller as needed, one order stopped,
    // and the pharmacy's supplies for them.
    {
      const med = (name: string, form: string) => db.medicines.find((m) => m.name === name && m.form === form)!;
      const order = (a: AdmissionRow, m: MedicineRow, dose: string, route: Route, frequency: string, atMs: number, more: { as_needed?: boolean; instructions?: string } = {}) => {
        const o: MedicationOrderRow = {
          id: wrng.uuid(), medicine_id: m.id, dose, route, frequency, as_needed: more.as_needed ?? false, instructions: more.instructions ?? null,
          doctor_id: demo.row.id, ordered_by: DEMO_DOC, ordered_at: iso(atMs), override_reason: null, overridden_warnings: null, stop: null, doses: [],
        };
        a.orders.push(o);
        log(atMs, DEMO_DOC, "medication_order.placed", "medication_order", o.id, a.patient_id, { route });
        return o;
      };
      const dose = (o: MedicationOrderRow, status: WardDoseStatus, atMs: number, note: string | null = null) => {
        if (atMs <= NOW) o.doses.push({ id: wrng.uuid(), status, at: iso(atMs), note, recorded_by: NURSE, recorded_at: iso(atMs + 2 * MIN), withdrawal: null });
      };
      const D3 = addDays(T, -3), D2 = addDays(T, -2), D1 = addDays(T, -1);
      const antibiotic = order(pneumonia, med("Ceftriaxone", "injection"), "1 g", "intravenous", "every 12 hours", at(D3, "11:15"), { instructions: "Over 30 minutes" });
      const painkiller = order(pneumonia, med("Paracetamol", "tablet"), "2 tablets", "oral", "up to every 6 hours", at(D3, "11:15"), { as_needed: true, instructions: "For fever above 38.5 °C or pain" });
      const stomach = order(pneumonia, med("Omeprazole", "capsule"), "1 capsule", "oral", "1+0+0", at(D3, "11:20"), { instructions: "Before breakfast" });
      for (const [day, time] of [[D3, "12:10"], [D3, "23:50"], [D2, "12:05"], [D2, "23:55"], [D1, "12:00"], [D1, "23:50"]] as const) dose(antibiotic, "given", at(day, time));
      dose(painkiller, "given", at(D3, "12:15"));
      dose(painkiller, "given", at(D2, "02:30"), "38.9 °C");
      dose(stomach, "given", at(D2, "07:30"));
      dose(stomach, "refused", at(D1, "07:30"), "Says it gives a headache");
      stomach.stop = { reason: "Not tolerated, no longer needed", stopped_by: DEMO_DOC, stopped_at: iso(at(D1, "09:20")) };
      supplyWard(pneumonia, new Map([[antibiotic.id, 7], [painkiller.id, 10]]), PHARM, at(D3, "11:50"));
      order(db.admissions.find((a) => a.number === "ADM-000004")!, med("Normal saline", "infusion"), "500 ml", "intravenous", "every 8 hours", past(NOW - 2 * HOUR, 120));
    }

    // The discharged stay's summary: signed on leaving, then amended and waiting for a signature.
    {
      const content = {
        diagnosis: "Acute gastroenteritis with moderate dehydration",
        hospital_course: "Admitted with vomiting and loose stools for two days.\nRehydrated with IV fluids for 24 hours, then by mouth. Eating normally from day 3.",
        procedures: null,
        condition_at_discharge: "Well, eating and drinking normally",
        home_medicines: "Oral rehydration salts after each loose stool\nZinc 20 mg once a day for 10 days",
        advice: "Boil drinking water. Come back at once if the vomiting returns.",
        follow_up_date: null,
      };
      const leftAt = Date.parse(home.discharged_at!);
      const signedAt = leftAt - 30 * MIN;
      home.summary = {
        id: wrng.uuid(),
        versions: [
          {
            version: 1, ...content, change_reason: null, recorded_by: DEMO_DOC, recorded_at: iso(signedAt - 10 * MIN),
            signature: { doctor: { id: demo.row.id, employee_number: demo.row.employee_number, full_name: demo.row.full_name }, signed_by: DEMO_DOC, signed_at: iso(signedAt) },
          },
          { version: 2, ...content, follow_up_date: addDays(T, 2), change_reason: "Follow-up date agreed by phone", recorded_by: DEMO_DOC, recorded_at: iso(leftAt + 26 * HOUR), signature: null },
        ],
      };
    }

    // Admitted by mistake two days ago, cancelled minutes later.
    const wrong = admit(adult("female"), colleague, F[1], at(addDays(T, -2), "13:00"));
    const cancelledAt = iso(at(addDays(T, -2), "13:12"));
    wrong.stays[0].ended_at = cancelledAt;
    Object.assign(wrong, { status: "cancelled", cancelled_at: cancelledAt, cancelled_by: FRONT });
    log(at(addDays(T, -2), "13:12"), FRONT, "admission.cancelled", "admission", wrong.id, wrong.patient_id, {});
  }

  /* --------------------------------------------- doctors' payouts */

  // Guide 3.9: a payout pays every share earned until then. The accountant paid Dr Rahman
  // twice and one colleague once, so newer visits are waiting to be paid out.
  const payOut = (doctorId: Uuid, back: number, reference: string, noteText: string | null = null) => {
    const paidMs = at(addDays(T, -back), "17:10");
    const before = iso(paidMs);
    const lines = doctorShares(doctorId).earned.filter(({ inv }) =>
      db.payments.filter((p) => p.invoice_id === inv.id).every((p) => p.received_at < before) && inv.issued_at < before,
    );
    if (!lines.length) return;
    const p: DoctorPayoutRow = {
      id: uuid(),
      number: nextNumber("payout"),
      doctor_id: doctorId,
      amount: money(lines.reduce((s, l) => s + l.share, 0)),
      method: "bank_transfer",
      reference,
      note: noteText,
      cash_shift_id: null,
      paid_by: ACCOUNTS,
      paid_at: before,
      lines: lines.map((l) => ({ invoice_item_id: l.line.id, share: money(l.share) })),
    };
    db.doctorPayouts.push(p);
    log(paidMs, ACCOUNTS, "doctor_payout.made", "doctor_payout", p.id, null, { number: p.number, amount: p.amount });
  };
  payOut(demo.row.id, 21, "TRX 90112");
  payOut(doctors[1].row.id, 14, "TRX 90388");
  payOut(demo.row.id, 7, "TRX 90571", "Fees up to last week");

  /* ------------------------------------------ insurers and companies */

  // Guide 3.9: two insurers and an employer (and one retired insurer), and who they cover.
  const payer = (name: string, kind: "insurance" | "corporate", contact: string, phone: string, email: string, address: string, active = true): PayerRow => {
    const t = iso(at(addDays(T, -200), "10:00"));
    const p: PayerRow = { id: uuid(), name, kind, contact_person: contact, phone, email, address, is_active: active, created_at: t, updated_at: t };
    db.payers.push(p);
    return p;
  };
  const greenLife = payer("Green Life Insurance", "insurance", "Farzana Haque, claims desk", "+880 2 5550 1200", "claims@greenlife.example", "14 Example Road, Dhaka");
  const demoTextiles = payer("Demo Textiles Ltd", "corporate", "Rafi Karim, HR", "+880 2 5550 3400", "hr@demotextiles.example", "Plot 7, Example Industrial Area, Gazipur");
  payer("Sample Mutual", "insurance", "Policy office", "+880 2 5550 7788", "office@samplemutual.example", "Example Avenue, Chattogram");
  const oldMutual = payer("Old Mutual Example", "insurance", "Closed", "+880 2 5550 0001", "info@oldmutual.example", "Example Lane, Dhaka", false);
  const policy = (p: PatientRow, by: PayerRow, member: string, percent: string, from: string | null, until: string | null, setBy: PersonRef = FRONT, active = true): PolicyRow => {
    const t = iso(at(addDays(T, -60), "11:00"));
    const row: PolicyRow = {
      id: uuid(), patient_id: p.id, payer_id: by.id, member_number: member, cover_percent: percent,
      valid_from: from, valid_until: until, is_active: active, set_by: setBy, created_at: t, updated_at: t,
    };
    db.policies.push(row);
    return row;
  };
  const owing = db.invoices
    .filter((i) => !i.void && !i.admission_id && !i.dispensation_id && i.issued_by.id === FRONT.id && owedOn(i) >= 25000)
    .filter((i) => !byId(db.patients, i.patient_id)!.merged_into)
    .sort((a, b) => b.issued_at.localeCompare(a.issued_at));
  const covered = new Set<Uuid>();
  /** The newest unpaid bill at least that old, of a patient not covered yet, and their new policy. */
  const cover = (minAge: number, by: PayerRow, member: string, percent: string, setBy: PersonRef = ADMIN) => {
    const inv = owing.find((i) => daysOld(i) >= minAge && !covered.has(i.patient_id));
    if (!inv) return null;
    covered.add(inv.patient_id);
    return { inv, pol: policy(byId(db.patients, inv.patient_id)!, by, member, percent, addDays(T, -90), addDays(T, 275), setBy) };
  };
  // Three with an unpaid bill nobody has claimed yet; the first also has a policy that ran out.
  const first = cover(0, greenLife, "GL-440100", "80.00");
  cover(0, greenLife, "GL-440137", "80.00", FRONT);
  cover(0, demoTextiles, "EMP/2212", "100.00");
  if (first) policy(byId(db.patients, first.inv.patient_id)!, oldMutual, "OM-99120", "50.00", addDays(T, -800), addDays(T, -435), FRONT, false);

  // Claims in every state. The front desk made them, so the accountant can settle them,
  // except CLM-000006, which the accountant made. One was made by whoever set the policy.
  const claim = (minAge: number, by: PayerRow, member: string, percent: string, approval: string | null, who: PersonRef = FRONT, setBy: PersonRef = ADMIN) => {
    const hit = cover(minAge, by, member, percent, setBy);
    if (!hit) return null;
    const t = Date.parse(hit.inv.issued_at) + 20 * MIN;
    const c: ClaimRow = {
      id: uuid(), number: nextNumber("claim"), invoice_id: hit.inv.id, payer_id: by.id, member_number: member, cover_percent: percent,
      policy_set_by_id: setBy.id, approval_reference: approval, amount: money(Math.min(policyShare(hit.inv, percent), owedOn(hit.inv))),
      claimed_by: who, claimed_at: iso(t), adjustments: [], refunds: [],
    };
    db.claims.push(c);
    log(t, who, "claim.made", "payer_claim", c.id, hit.inv.patient_id, { number: c.number, invoice: hit.inv.number, amount: c.amount });
    return c;
  };
  const payerPaid = (by: PayerRow, back: number, reference: string, parts: [ClaimRow | null, number][], bounced?: string) => {
    const lines = parts.flatMap(([c, share]) => (c ? [{ claim_id: c.id, amount: money(Math.round((cents(c.amount) * share) / 100) * 100 || cents(c.amount)) }] : []));
    if (!lines.length) return;
    const t = at(addDays(T, -back), "15:00");
    const p: PayerPaymentRow = {
      id: uuid(), number: nextNumber("payerPayment"), payer_id: by.id, amount: money(lines.reduce((s, l) => s + cents(l.amount), 0)),
      method: "bank_transfer", reference, received_by: ACCOUNTS, received_at: iso(t), lines,
      reversal: bounced ? { reason: bounced, reversed_by: ACCOUNTS, reversed_at: iso(t + 22 * HOUR) } : null,
    };
    db.payerPayments.push(p);
    log(t, ACCOUNTS, "payer_payment.received", "payer_payment", p.id, null, { number: p.number, amount: p.amount });
  };
  claim(6, greenLife, "GL-440311", "80.00", "AP-7781");
  claim(6, greenLife, "GL-440348", "80.00", null, FRONT, FRONT);
  const partPaid = claim(8, greenLife, "GL-440385", "80.00", "AP-7702");
  const wroteOff = claim(8, greenLife, "GL-440422", "80.00", "AP-7655");
  const company = claim(8, demoTextiles, "EMP/2230", "100.00", null);
  claim(8, greenLife, "GL-440459", "80.00", "AP-7690", ACCOUNTS);
  const refused = claim(8, demoTextiles, "EMP/2241", "100.00", null);
  payerPaid(greenLife, 5, "CHQ 004412", [[partPaid, 0.5]], "The cheque bounced");
  payerPaid(greenLife, 2, "TRX 55120", [[partPaid, 0.5], [wroteOff, 0.75]]);
  payerPaid(demoTextiles, 3, "TRX 71190", [[company, 1]]);
  const adjust = (c: ClaimRow | null, kind: "back_to_patient" | "written_off", reason: string, back: number) => {
    const left = c ? claimFigures(c).outstanding : 0;
    if (!c || left <= 0) return;
    const t = at(addDays(T, -back), "16:20");
    c.adjustments.push({ id: uuid(), kind, amount: money(left), reason, recorded_by: ACCOUNTS, recorded_at: iso(t), reversal: null });
    log(t, ACCOUNTS, "claim.adjusted", "payer_claim", c.id, byId(db.invoices, c.invoice_id)!.patient_id, { number: c.number, kind, amount: money(left) });
  };
  adjust(wroteOff, "written_off", "The insurer's tariff is lower; the manager agreed to write off the rest", 1);
  adjust(refused, "back_to_patient", "Left the company before the visit", 4);

  db.audit.sort((x, y) => x.at.localeCompare(y.at));
}
