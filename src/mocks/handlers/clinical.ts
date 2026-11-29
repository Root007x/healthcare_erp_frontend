/** Consultations (versioned, signed, amended) and clinical notes (guide 3.5, 3.6, 7.2). */
import type { ConsultationContent, ConsultationVersion, Diagnosis, DiagnosisKind, NoteKind } from "@/api/types";
import { byId, linkedStaff, mustFind } from "../domain";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { created, route, type Ctx } from "../lib/http";
import { uuid } from "../lib/random";
import { nowIso } from "../lib/time";
import { Validator } from "../lib/validate";
import { db, type ConsultationRow, type NoteRow } from "../store";
import { consultationDetailView, consultationSummary, consultationView, noteView } from "../views";
import { getAppointment } from "./appointments-queue";
import { auditCtx, requireTheDoctor } from "./guards";
import { getPatient } from "./patients";

const ICD10 = /^[A-TV-Z][0-9][0-9AB](\.[0-9A-TV-Z]{1,4})?$/;
const KINDS: readonly DiagnosisKind[] = ["primary", "secondary", "provisional"];
const NOTE_KINDS: readonly NoteKind[] = ["doctor_note", "nursing_note", "progress_note"];

export const getConsultation = (id: string) => mustFind(db.consultations, id, "Consultation not found");

/** Reads a full consultation snapshot (every save sends every field). */
function readContent(v: Validator): ConsultationContent {
  const chief = v.str("chief_complaint", { required: true, min: 2, max: 500 });
  const symptoms = v.str("symptoms", { max: 4000 });
  const examination = v.str("examination", { max: 4000 });
  const plan = v.str("assessment_plan", { max: 4000 });
  const rawDiagnoses = v.list("diagnoses", { max: 20 }) ?? [];
  const diagnoses: Diagnosis[] = rawDiagnoses.map((raw, i) => {
    const inner = new Validator((raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>, ["body", "diagnoses", i], v.errors);
    const kind = inner.oneOf("kind", KINDS, { notNull: true }) ?? "primary";
    const description = inner.str("description", { required: true, min: 2, max: 300 });
    const code = inner.str("icd10_code", { upper: true, pattern: ICD10 });
    return { kind, description: description ?? "", icd10_code: code ?? null };
  });
  if (diagnoses.filter((d) => d.kind === "primary").length > 1) {
    v.rule("At most one diagnosis can be primary; mark the others secondary or provisional");
  }
  const followUp = v.day("follow_up_date");
  const instructions = v.str("follow_up_instructions", { max: 1000 });
  return {
    chief_complaint: chief ?? "",
    symptoms: symptoms ?? null,
    examination: examination ?? null,
    assessment_plan: plan ?? null,
    diagnoses,
    follow_up_date: followUp ?? null,
    follow_up_instructions: instructions ?? null,
  };
}

const sameContent = (a: ConsultationContent, b: ConsultationContent) =>
  a.chief_complaint === b.chief_complaint &&
  a.symptoms === b.symptoms &&
  a.examination === b.examination &&
  a.assessment_plan === b.assessment_plan &&
  a.follow_up_date === b.follow_up_date &&
  a.follow_up_instructions === b.follow_up_instructions &&
  JSON.stringify(a.diagnoses) === JSON.stringify(b.diagnoses);

const contentOf = (v: ConsultationVersion): ConsultationContent => ({
  chief_complaint: v.chief_complaint,
  symptoms: v.symptoms,
  examination: v.examination,
  assessment_plan: v.assessment_plan,
  diagnoses: v.diagnoses,
  follow_up_date: v.follow_up_date,
  follow_up_instructions: v.follow_up_instructions,
});

/** The doctor rule plus the author rule (guide 5.3). */
export function requireAuthor(ctx: Ctx, c: ConsultationRow, what: string) {
  const appt = byId(db.appointments, c.appointment_id)!;
  requireTheDoctor(ctx, appt.doctor_id, what);
  if (c.author_id !== ctx.user.id) throw forbidden("Only the account that opened this consultation can change it");
}

function staleCheck(c: ConsultationRow, based: number) {
  const current = c.versions[c.versions.length - 1];
  if (based !== current.version) {
    throw conflict(
      `This consultation has changed since version ${based}; it is now at version ${current.version}. Review the latest version and try again.`,
      { current_version: current.version },
    );
  }
  return current;
}

export const clinicalHandlers = [
  route(
    "get",
    "/appointments/:appointmentId/consultation",
    (ctx: Ctx) => {
      const a = getAppointment(ctx.params.appointmentId);
      const c = db.consultations.find((x) => x.appointment_id === a.id);
      if (!c) throw notFound("No consultation has been opened for this appointment");
      auditCtx(ctx, { action: "consultation.viewed", resource_type: "consultation", resource_id: c.id, patient_id: a.patient_id });
      return consultationDetailView(c);
    },
    { perms: ["consultations:read"] },
  ),

  route(
    "post",
    "/appointments/:appointmentId/consultation",
    (ctx: Ctx) => {
      const a = getAppointment(ctx.params.appointmentId);
      requireTheDoctor(ctx, a.doctor_id, "write its consultation");
      const v = new Validator(ctx.body);
      const content = readContent(v);
      v.done();
      if (a.status !== "in_consultation" && a.status !== "completed") throw badRequest("Call the patient in before opening a consultation");
      if (db.consultations.some((x) => x.appointment_id === a.id)) throw conflict("This appointment already has a consultation");
      if (content.follow_up_date && content.follow_up_date <= a.queue_date) throw badRequest("The follow-up date must be after the visit");
      const now = nowIso();
      const c: ConsultationRow = {
        id: uuid(),
        appointment_id: a.id,
        created_at: now,
        signed_at: null,
        author_id: ctx.user.id,
        versions: [{ ...content, version: 1, status: "draft", recorded_by: ctx.actor, recorded_at: now, change_reason: null }],
      };
      db.consultations.push(c);
      auditCtx(ctx, { action: "consultation.opened", resource_type: "consultation", resource_id: c.id, patient_id: a.patient_id });
      return created(consultationView(c));
    },
    { perms: ["consultations:write"] },
  ),

  route(
    "get",
    "/consultations/:consultationId",
    (ctx: Ctx) => {
      const c = getConsultation(ctx.params.consultationId);
      const a = byId(db.appointments, c.appointment_id)!;
      auditCtx(ctx, { action: "consultation.viewed", resource_type: "consultation", resource_id: c.id, patient_id: a.patient_id });
      return consultationDetailView(c);
    },
    { perms: ["consultations:read"] },
  ),

  route(
    "post",
    "/consultations/:consultationId/versions",
    (ctx: Ctx) => {
      const c = getConsultation(ctx.params.consultationId);
      requireAuthor(ctx, c, "write its consultation");
      const v = new Validator(ctx.body);
      const content = readContent(v);
      const based = v.int("based_on_version", { required: true, min: 1 });
      const reason = v.str("change_reason", { min: 3, max: 500 });
      v.done();
      const a = byId(db.appointments, c.appointment_id)!;
      const current = staleCheck(c, based!);
      if (content.follow_up_date && content.follow_up_date <= a.queue_date) throw badRequest("The follow-up date must be after the visit");
      if (sameContent(content, contentOf(current))) throw badRequest("Nothing to change: the consultation already says this");
      const signed = current.status === "signed";
      if (signed && !reason) throw badRequest("This consultation is signed: say why it is being amended");
      if (signed && !content.diagnoses.length) throw badRequest("Add at least one diagnosis (a provisional one will do) first");
      c.versions.push({
        ...content,
        version: current.version + 1,
        status: current.status,
        recorded_by: ctx.actor,
        recorded_at: nowIso(),
        change_reason: signed ? reason! : (reason ?? null),
      });
      auditCtx(ctx, {
        action: signed ? "consultation.amended" : "consultation.saved",
        resource_type: "consultation",
        resource_id: c.id,
        patient_id: a.patient_id,
        details: { version: current.version + 1 },
      });
      return created(consultationView(c));
    },
    { perms: ["consultations:write"] },
  ),

  route(
    "post",
    "/consultations/:consultationId/sign",
    (ctx: Ctx) => {
      const c = getConsultation(ctx.params.consultationId);
      requireAuthor(ctx, c, "sign its consultation");
      const v = new Validator(ctx.body);
      const based = v.int("based_on_version", { required: true, min: 1 });
      v.done();
      const current = staleCheck(c, based!);
      if (current.status === "signed") throw badRequest("This consultation is already signed");
      if (!current.diagnoses.length) throw badRequest("Add at least one diagnosis (a provisional one will do) first");
      const now = nowIso();
      c.versions.push({ ...current, version: current.version + 1, status: "signed", recorded_by: ctx.actor, recorded_at: now, change_reason: null });
      c.signed_at = now;
      const a = byId(db.appointments, c.appointment_id)!;
      auditCtx(ctx, { action: "consultation.signed", resource_type: "consultation", resource_id: c.id, patient_id: a.patient_id, details: { version: current.version + 1 } });
      return consultationView(c);
    },
    { perms: ["consultations:write"] },
  ),

  /* -------------------------------------------------------------- notes */
  route(
    "get",
    "/consultations/:consultationId/notes",
    (ctx: Ctx) => {
      const c = getConsultation(ctx.params.consultationId);
      const a = byId(db.appointments, c.appointment_id)!;
      auditCtx(ctx, { action: "clinical_note.viewed", resource_type: "consultation", resource_id: c.id, patient_id: a.patient_id });
      return db.notes
        .filter((n) => n.consultation_id === c.id)
        .sort((x, y) => x.created_at.localeCompare(y.created_at))
        .map(noteView);
    },
    { perms: ["consultations:read"] },
  ),

  route(
    "post",
    "/consultations/:consultationId/notes",
    (ctx: Ctx) => {
      const c = getConsultation(ctx.params.consultationId);
      const v = new Validator(ctx.body);
      const kind = v.oneOf("kind", NOTE_KINDS, { required: true });
      const text = v.str("text", { required: true, min: 2, max: 4000 });
      const corrects = v.uuid("corrects_note_id");
      v.done();
      const staff = linkedStaff(ctx.user.id);
      if (kind === "doctor_note" && !(staff?.is_active && staff.staff_type === "doctor")) {
        throw forbidden("Only a doctor (an account linked to an active doctor record) can add a doctor's note");
      }
      if (kind === "nursing_note" && !(staff?.is_active && staff.staff_type === "nurse")) {
        throw forbidden("Only a nurse (an account linked to an active nurse record) can add a nursing note");
      }
      if (corrects) {
        const original = db.notes.find((n) => n.id === corrects);
        if (!original || original.consultation_id !== c.id) throw badRequest("That note isn't on this consultation");
        if (original.author.id !== ctx.user.id) throw forbidden("You can only correct your own notes");
      }
      const note: NoteRow = {
        id: uuid(),
        consultation_id: c.id,
        kind: kind!,
        text: text!,
        author: ctx.actor,
        created_at: nowIso(),
        corrects_note_id: corrects ?? null,
      };
      db.notes.push(note);
      const a = byId(db.appointments, c.appointment_id)!;
      auditCtx(ctx, { action: "clinical_note.added", resource_type: "clinical_note", resource_id: note.id, patient_id: a.patient_id, details: { kind } });
      return created(noteView(note));
    },
    { perms: ["clinical_notes:write"] },
  ),

  route(
    "get",
    "/patients/:patientId/consultations",
    (ctx: Ctx) => {
      const p = getPatient(ctx.params.patientId);
      auditCtx(ctx, { action: "consultation.viewed", resource_type: "patient", resource_id: p.id, patient_id: p.id });
      const appts = new Map(db.appointments.filter((a) => a.patient_id === p.id).map((a) => [a.id, a]));
      return db.consultations
        .filter((c) => appts.has(c.appointment_id))
        .sort((x, y) => {
          const ax = appts.get(x.appointment_id)!;
          const ay = appts.get(y.appointment_id)!;
          return ay.queue_date.localeCompare(ax.queue_date) || y.created_at.localeCompare(x.created_at);
        })
        .map(consultationSummary);
    },
    { perms: ["consultations:read"] },
  ),
];
