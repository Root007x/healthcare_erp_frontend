/** Patient search, registration (with duplicate checks) and medical history (guide 3.2, 3.7). */
import type { BloodGroup, HistoryCategory, HistoryStatus, HistoryVersion, PatientMatch, Severity, Sex } from "@/api/types";
import { mustFind, nextNumber } from "../domain";
import { badRequest, conflict, fail } from "../lib/errors";
import { created, page, route, type Ctx } from "../lib/http";
import { uuid } from "../lib/random";
import { nowIso, today } from "../lib/time";
import { queryBool, querySearch, Validator } from "../lib/validate";
import { db, type HistoryEntryRow, type PatientRow } from "../store";
import { historyDetailView, historyView, patientView } from "../views";
import { auditCtx } from "./guards";

const SEXES: readonly Sex[] = ["male", "female", "other", "unknown"];
const BLOOD: readonly BloodGroup[] = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const NATIONAL_ID = /^[A-Za-z0-9-]{4,30}$/;
const CATEGORIES: readonly HistoryCategory[] = [
  "allergy", "chronic_condition", "past_surgery", "current_medication", "family_history", "immunization", "other",
];
const SEVERITIES: readonly Severity[] = ["mild", "moderate", "severe", "life_threatening"];

export const getPatient = (id: string) => mustFind(db.patients, id, "Patient not found");

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function matchesSearch(p: PatientRow, q: string): boolean {
  const lower = norm(q);
  if (norm(p.full_name).includes(lower)) return true;
  const compact = q.replace(/\s/g, "");
  const num = /^p-?0*(\d+)$/i.exec(compact) ?? /^0*(\d{1,6})$/.exec(compact);
  if (num && Number(p.patient_number.slice(2)) === Number(num[1])) return true;
  const digits = q.replace(/\D/g, "");
  const mostlyDigits = digits.length >= 4 && digits.length >= q.replace(/[\s()+.-]/g, "").length;
  if (mostlyDigits && p.phone && p.phone.replace(/\D/g, "").includes(digits)) return true;
  if (p.national_id && p.national_id === compact.toUpperCase()) return true;
  return false;
}

interface PatientInput {
  full_name?: string | null;
  sex?: Sex | null;
  date_of_birth?: string | null;
  dob_is_estimated?: boolean | null;
  blood_group?: BloodGroup | null;
  phone?: string | null;
  email?: string | null;
  national_id?: string | null;
  address?: string | null;
  emergency_contact_name?: string | null;
  emergency_contact_relationship?: string | null;
  emergency_contact_phone?: string | null;
  sms_reminders?: boolean | null;
}

function readPatient(body: Record<string, unknown>, creating: boolean): { input: PatientInput; confirmNew: boolean } {
  const v = new Validator(body);
  const input: PatientInput = {
    full_name: v.str("full_name", { required: creating, notNull: true, min: 2, max: 200 }),
    sex: v.oneOf("sex", SEXES, { required: creating, notNull: true }),
    date_of_birth: v.day("date_of_birth"),
    dob_is_estimated: v.bool("dob_is_estimated", { notNull: true }),
    blood_group: v.oneOf("blood_group", BLOOD),
    phone: v.phone("phone"),
    email: v.email("email"),
    national_id: v.str("national_id", { pattern: NATIONAL_ID, upper: true }),
    address: v.str("address", { max: 500 }),
    emergency_contact_name: v.str("emergency_contact_name", { min: 2, max: 200 }),
    emergency_contact_relationship: v.str("emergency_contact_relationship", { max: 50 }),
    emergency_contact_phone: v.phone("emergency_contact_phone"),
    sms_reminders: v.bool("sms_reminders", { notNull: true }),
  };
  const confirmNew = v.bool("confirm_new") === true;
  if (input.date_of_birth && input.date_of_birth > today()) {
    v.push("value_error", ["date_of_birth"], "Value error, The date of birth can't be in the future", input.date_of_birth);
  }
  if (input.dob_is_estimated === true && !input.date_of_birth && (creating || input.date_of_birth === null)) {
    v.rule("An estimated birth date needs a date_of_birth");
  }
  v.done();
  return { input, confirmNew };
}

function nationalIdOwner(nid: string | null | undefined, exceptId?: string) {
  if (!nid) return undefined;
  return db.patients.find((p) => p.id !== exceptId && p.national_id === nid);
}

function likelyDuplicates(input: PatientInput): PatientMatch[] {
  const name = input.full_name ? norm(input.full_name) : null;
  const dob = input.date_of_birth ?? null;
  const phone = input.phone ?? null;
  return db.patients
    .filter((p) => {
      if (p.merged_into) return false;
      const sameName = !!name && norm(p.full_name) === name;
      const sameDob = !!dob && p.date_of_birth === dob;
      const samePhone = !!phone && p.phone === phone;
      return (sameName && sameDob) || (samePhone && sameDob) || (sameName && samePhone);
    })
    .slice(0, 5)
    .map((p) => ({
      id: p.id,
      patient_number: p.patient_number,
      full_name: p.full_name,
      sex: p.sex,
      date_of_birth: p.date_of_birth,
      phone: p.phone,
    }));
}

const getEntry = (patientId: string, entryId: string): HistoryEntryRow => {
  const e = mustFind(db.history, entryId, "Medical history entry not found");
  if (e.patient_id !== patientId) throw fail(404, "Medical history entry not found");
  return e;
};

export const patientHandlers = [
  route(
    "get",
    "/patients",
    (ctx: Ctx) => {
      const q = querySearch(ctx.query);
      const rows = db.patients
        // Guide 3.2: search no longer finds a merged duplicate.
        .filter((p) => !p.merged_into && (!q || matchesSearch(p, q)))
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.patient_number.localeCompare(a.patient_number));
      return page(ctx, rows, patientView);
    },
    { perms: ["patients:read"] },
  ),

  route(
    "get",
    "/patients/by-number/:patientNumber",
    (ctx: Ctx) => {
      const raw = decodeURIComponent(ctx.params.patientNumber).replace(/\s/g, "").toUpperCase();
      const m = /^P?-?0*(\d{1,9})$/.exec(raw);
      const wanted = m ? `P-${m[1].padStart(6, "0")}` : raw;
      const p = db.patients.find((x) => x.patient_number === wanted);
      if (!p) throw fail(404, "Patient not found");
      return patientView(p);
    },
    { perms: ["patients:read"] },
  ),

  route(
    "post",
    "/patients",
    (ctx: Ctx) => {
      const { input, confirmNew } = readPatient(ctx.body, true);
      const owner = nationalIdOwner(input.national_id);
      if (owner) throw conflict(`This national ID is already registered to patient ${owner.patient_number}`);
      if (!confirmNew) {
        const matches = likelyDuplicates(input);
        if (matches.length) {
          throw conflict(
            "This patient may already be registered. Check the matches; to register a new patient anyway, send the request again with confirm_new set to true.",
            { matches },
          );
        }
      }
      const now = nowIso();
      const p: PatientRow = {
        id: uuid(),
        patient_number: nextNumber("patient"),
        full_name: input.full_name!,
        sex: input.sex!,
        date_of_birth: input.date_of_birth ?? null,
        dob_is_estimated: input.dob_is_estimated ?? false,
        blood_group: input.blood_group ?? null,
        phone: input.phone ?? null,
        email: input.email ?? null,
        national_id: input.national_id ?? null,
        address: input.address ?? null,
        emergency_contact_name: input.emergency_contact_name ?? null,
        emergency_contact_relationship: input.emergency_contact_relationship ?? null,
        emergency_contact_phone: input.emergency_contact_phone ?? null,
        sms_reminders: input.sms_reminders ?? true,
        merged_into: null,
        merged_at: null,
        merged_by: null,
        created_at: now,
        updated_at: now,
      };
      db.patients.push(p);
      auditCtx(ctx, { action: "patient.created", resource_type: "patient", resource_id: p.id, patient_id: p.id, details: { patient_number: p.patient_number } });
      return created(patientView(p));
    },
    { perms: ["patients:manage"] },
  ),

  route("get", "/patients/:patientId", (ctx: Ctx) => patientView(getPatient(ctx.params.patientId)), {
    perms: ["patients:read"],
  }),

  route(
    "patch",
    "/patients/:patientId",
    (ctx: Ctx) => {
      const p = getPatient(ctx.params.patientId);
      const { input } = readPatient(ctx.body, false);
      const owner = nationalIdOwner(input.national_id, p.id);
      if (owner) throw conflict(`This national ID is already registered to patient ${owner.patient_number}`);
      const nextDob = input.date_of_birth !== undefined ? input.date_of_birth : p.date_of_birth;
      const nextEstimated = input.dob_is_estimated ?? p.dob_is_estimated;
      if (nextEstimated && !nextDob && input.dob_is_estimated === true) {
        const v = new Validator(ctx.body);
        v.rule("An estimated birth date needs a date_of_birth");
        v.done();
      }
      for (const [k, val] of Object.entries(input) as [keyof PatientInput, unknown][]) {
        if (val !== undefined) (p as unknown as Record<string, unknown>)[k] = val;
      }
      if (!p.date_of_birth) p.dob_is_estimated = false;
      p.updated_at = nowIso();
      auditCtx(ctx, { action: "patient.updated", resource_type: "patient", resource_id: p.id, patient_id: p.id, details: { fields: Object.keys(input).filter((k) => input[k as keyof PatientInput] !== undefined) } });
      return patientView(p);
    },
    { perms: ["patients:manage"] },
  ),

  /* --------------------------------------------------- medical history */
  route(
    "get",
    "/patients/:patientId/medical-history",
    (ctx: Ctx) => {
      const p = getPatient(ctx.params.patientId);
      const category = ctx.query.get("category");
      const withErrors = queryBool(ctx.query, "include_entered_in_error");
      auditCtx(ctx, { action: "medical_history.viewed", resource_type: "patient", resource_id: p.id, patient_id: p.id });
      return db.history
        .filter((e) => e.patient_id === p.id)
        .filter((e) => !category || e.category === category)
        .filter((e) => withErrors || e.versions[e.versions.length - 1].status !== "entered_in_error")
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map(historyView);
    },
    { perms: ["medical_history:read"] },
  ),

  route(
    "get",
    "/patients/:patientId/medical-history/:entryId",
    (ctx: Ctx) => {
      const p = getPatient(ctx.params.patientId);
      const e = getEntry(p.id, ctx.params.entryId);
      auditCtx(ctx, { action: "medical_history.viewed", resource_type: "medical_history", resource_id: e.id, patient_id: p.id });
      return historyDetailView(e);
    },
    { perms: ["medical_history:read"] },
  ),

  route(
    "post",
    "/patients/:patientId/medical-history",
    (ctx: Ctx) => {
      const p = getPatient(ctx.params.patientId);
      const v = new Validator(ctx.body);
      const category = v.oneOf("category", CATEGORIES, { required: true });
      const title = v.str("title", { required: true, min: 2, max: 200 });
      const details = v.str("details", { max: 2000 });
      const severity = v.oneOf("severity", SEVERITIES);
      const status = v.oneOf("status", ["active", "resolved"] as const, { notNull: true });
      const onset = v.day("onset_date");
      if (onset && onset > today()) v.push("value_error", ["onset_date"], "Value error, The onset date can't be in the future", onset);
      v.done();
      if (category === "immunization") {
        throw badRequest(`Record vaccinations on the patient's vaccination chart (/patients/${p.id}/immunizations)`);
      }
      const version: HistoryVersion = {
        version: 1,
        title: title!,
        details: details ?? null,
        severity: severity ?? null,
        status: status ?? "active",
        onset_date: onset ?? null,
        recorded_by: ctx.actor,
        recorded_at: nowIso(),
        change_reason: null,
      };
      const e: HistoryEntryRow = { id: uuid(), patient_id: p.id, category: category!, created_at: version.recorded_at, versions: [version] };
      db.history.push(e);
      auditCtx(ctx, { action: "medical_history.recorded", resource_type: "medical_history", resource_id: e.id, patient_id: p.id, details: { category } });
      return created(historyView(e));
    },
    { perms: ["medical_history:write"] },
  ),

  route(
    "post",
    "/patients/:patientId/medical-history/:entryId/versions",
    (ctx: Ctx) => {
      const p = getPatient(ctx.params.patientId);
      const e = getEntry(p.id, ctx.params.entryId);
      const v = new Validator(ctx.body);
      const title = v.str("title", { min: 2, max: 200, notNull: true });
      const details = v.str("details", { max: 2000 });
      const severity = v.oneOf("severity", SEVERITIES);
      const status = v.oneOf<HistoryStatus>("status", ["active", "resolved", "entered_in_error"], { notNull: true });
      const onset = v.day("onset_date");
      const reason = v.str("change_reason", { required: true, min: 3, max: 500 });
      const based = v.int("based_on_version", { required: true, min: 1 });
      if (onset && onset > today()) v.push("value_error", ["onset_date"], "Value error, The onset date can't be in the future", onset);
      v.done();
      const current = e.versions[e.versions.length - 1];
      if (current.status === "entered_in_error") throw badRequest("This entry was entered in error and can't be changed");
      if (based !== current.version) {
        throw conflict(
          `This entry has changed since version ${based}; it is now at version ${current.version}. Review the latest version and try again.`,
          { current_version: current.version },
        );
      }
      const next: HistoryVersion = {
        ...current,
        ...(title !== undefined ? { title: title! } : {}),
        ...(details !== undefined ? { details } : {}),
        ...(severity !== undefined ? { severity } : {}),
        ...(status !== undefined ? { status: status! } : {}),
        ...(onset !== undefined ? { onset_date: onset } : {}),
        version: current.version + 1,
        recorded_by: ctx.actor,
        recorded_at: nowIso(),
        change_reason: reason!,
      };
      const same = (["title", "details", "severity", "status", "onset_date"] as const).every((k) => next[k] === current[k]);
      if (same) throw badRequest("Nothing to change: the entry already says this");
      e.versions.push(next);
      auditCtx(ctx, { action: "medical_history.revised", resource_type: "medical_history", resource_id: e.id, patient_id: p.id, details: { version: next.version } });
      return created(historyView(e));
    },
    { perms: ["medical_history:write"] },
  ),
];
