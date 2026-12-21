/**
 * Medical certificates and referral letters (guide 3.6), as the backend's
 * `medical_document.py`: issued from a consultation by its doctor through the account
 * that wrote it, never changed, cancelled only by the issuing account. Reading needs
 * `consultations:read` and is audited. The PDFs are in `printouts.ts`.
 */
import type { CertificateKind, ReferralUrgency } from "@/api/types";
import { byId, diagnosisLine, mustFind, nextNumber } from "../domain";
import { badRequest, forbidden } from "../lib/errors";
import { created, route, type Ctx } from "../lib/http";
import { uuid } from "../lib/random";
import { addDays, daysBetween, nowIso } from "../lib/time";
import { Validator } from "../lib/validate";
import { db, type CertificateRow, type ConsultationRow, type ReferralLetterRow } from "../store";
import { certificateView, referralLetterView } from "../views";
import { getConsultation, requireAuthor } from "./clinical";
import { auditCtx, requireTheDoctor } from "./guards";

const KINDS: readonly CertificateKind[] = ["sick_leave", "fitness", "attendance"];
const URGENCIES: readonly ReferralUrgency[] = ["routine", "urgent"];
const MAX_DAYS_BEFORE_VISIT = 7;
const MAX_UNFIT_DAYS = 90;

const current = (c: ConsultationRow) => c.versions[c.versions.length - 1];

function requireIssuer(ctx: Ctx, c: ConsultationRow, issuedBy: string) {
  requireTheDoctor(ctx, byId(db.appointments, c.appointment_id)!.doctor_id, "cancel this document");
  if (issuedBy !== ctx.user.id) throw forbidden("Only the doctor who issued a document can cancel it");
}

function cancelReason(ctx: Ctx) {
  const v = new Validator(ctx.body);
  const reason = v.str("reason", { required: true, min: 3, max: 500 });
  v.done();
  return reason!;
}

export const getCertificate = (id: string) => mustFind(db.certificates, id, "Certificate not found");
export const getReferralLetter = (id: string) => mustFind(db.referralLetters, id, "Referral letter not found");

export const documentHandlers = [
  route(
    "post",
    "/consultations/:consultationId/certificates",
    (ctx: Ctx) => {
      const c = getConsultation(ctx.params.consultationId);
      requireAuthor(ctx, c, "issue documents from this consultation");
      const v = new Validator(ctx.body);
      const kind = v.oneOf("kind", KINDS, { required: true });
      const unfitFrom = v.day("unfit_from");
      const unfitUntil = v.day("unfit_until");
      const fitFrom = v.day("fit_from");
      const showDiagnosis = v.bool("show_diagnosis", { notNull: true });
      const remarks = v.str("remarks", { min: 1, max: 1000 });
      if (kind && !v.errors.length) {
        if (!unfitFrom !== !unfitUntil) v.rule("Give both unfit_from and unfit_until, or neither");
        else if (unfitFrom && unfitUntil && unfitFrom > unfitUntil) v.rule("unfit_from must not be after unfit_until");
        else if (kind === "sick_leave" && (!unfitFrom || fitFrom)) v.rule("A sick-leave certificate needs unfit_from and unfit_until only");
        else if (kind === "fitness" && !fitFrom) v.rule("A fitness certificate needs fit_from");
        else if (kind === "fitness" && unfitUntil && fitFrom! <= unfitUntil) v.rule("fit_from must be after unfit_until");
        else if (kind === "attendance" && (unfitFrom || fitFrom)) v.rule("An attendance certificate has no dates");
      }
      v.done();
      const visitDay = byId(db.appointments, c.appointment_id)!.queue_date;
      for (const day of [unfitFrom, fitFrom]) {
        if (day && day < addDays(visitDay, -MAX_DAYS_BEFORE_VISIT)) {
          throw badRequest(`Certificate dates can start at most ${MAX_DAYS_BEFORE_VISIT} days before the visit`);
        }
      }
      if (unfitFrom && unfitUntil && daysBetween(unfitFrom, unfitUntil) + 1 > MAX_UNFIT_DAYS) {
        throw badRequest(`A certificate covers at most ${MAX_UNFIT_DAYS} days unfit`);
      }
      const diagnosis = showDiagnosis ? diagnosisLine(current(c)) : null;
      if (showDiagnosis && !diagnosis) throw badRequest("The consultation has no diagnosis to show");
      const appt = byId(db.appointments, c.appointment_id)!;
      const row: CertificateRow = {
        id: uuid(),
        number: nextNumber("certificate"),
        consultation_id: c.id,
        patient_id: appt.patient_id,
        doctor_id: appt.doctor_id,
        diagnosis,
        issued_by: ctx.actor,
        issued_at: nowIso(),
        cancellation: null,
        kind: kind!,
        unfit_from: unfitFrom ?? null,
        unfit_until: unfitUntil ?? null,
        fit_from: fitFrom ?? null,
        remarks: remarks ?? null,
      };
      db.certificates.push(row);
      auditCtx(ctx, {
        action: "certificate.issued",
        resource_type: "certificate",
        resource_id: row.id,
        patient_id: row.patient_id,
        details: { consultation: c.id, number: row.number, kind: row.kind, shows_diagnosis: !!showDiagnosis },
      });
      return created(certificateView(row));
    },
    { perms: ["consultations:write"] },
  ),

  route(
    "get",
    "/certificates/:certificateId",
    (ctx: Ctx) => {
      const row = getCertificate(ctx.params.certificateId);
      auditCtx(ctx, { action: "certificate.viewed", resource_type: "certificate", resource_id: row.id, patient_id: row.patient_id });
      return certificateView(row);
    },
    { perms: ["consultations:read"] },
  ),

  route(
    "post",
    "/certificates/:certificateId/cancel",
    (ctx: Ctx) => {
      const row = getCertificate(ctx.params.certificateId);
      const reason = cancelReason(ctx);
      requireIssuer(ctx, getConsultation(row.consultation_id), row.issued_by.id);
      if (row.cancellation) throw badRequest("This certificate is already cancelled");
      row.cancellation = { reason, cancelled_by: ctx.actor, cancelled_at: nowIso() };
      auditCtx(ctx, { action: "certificate.cancelled", resource_type: "certificate", resource_id: row.id, patient_id: row.patient_id, details: { number: row.number } });
      return certificateView(row);
    },
    { perms: ["consultations:write"] },
  ),

  route(
    "get",
    "/patients/:patientId/certificates",
    (ctx: Ctx) => {
      const p = mustFind(db.patients, ctx.params.patientId, "Patient not found");
      auditCtx(ctx, { action: "certificate.listed", patient_id: p.id });
      return db.certificates
        .filter((r) => r.patient_id === p.id)
        .sort((a, b) => b.issued_at.localeCompare(a.issued_at) || b.number.localeCompare(a.number))
        .map(certificateView);
    },
    { perms: ["consultations:read"] },
  ),

  route(
    "post",
    "/consultations/:consultationId/referral-letters",
    (ctx: Ctx) => {
      const c = getConsultation(ctx.params.consultationId);
      requireAuthor(ctx, c, "issue documents from this consultation");
      const v = new Validator(ctx.body);
      const referredTo = v.str("referred_to", { required: true, min: 2, max: 200 });
      const urgency = v.oneOf("urgency", URGENCIES, { notNull: true });
      const reason = v.str("reason", { required: true, min: 3, max: 1000 });
      const summary = v.str("clinical_summary", { min: 1, max: 4000 });
      v.done();
      const appt = byId(db.appointments, c.appointment_id)!;
      const row: ReferralLetterRow = {
        id: uuid(),
        number: nextNumber("referralLetter"),
        consultation_id: c.id,
        patient_id: appt.patient_id,
        doctor_id: appt.doctor_id,
        diagnosis: diagnosisLine(current(c)),
        issued_by: ctx.actor,
        issued_at: nowIso(),
        cancellation: null,
        referred_to: referredTo!,
        urgency: urgency ?? "routine",
        reason: reason!,
        clinical_summary: summary ?? null,
      };
      db.referralLetters.push(row);
      auditCtx(ctx, {
        action: "referral_letter.issued",
        resource_type: "referral_letter",
        resource_id: row.id,
        patient_id: row.patient_id,
        details: { consultation: c.id, number: row.number, urgency: row.urgency },
      });
      return created(referralLetterView(row));
    },
    { perms: ["consultations:write"] },
  ),

  route(
    "get",
    "/referral-letters/:letterId",
    (ctx: Ctx) => {
      const row = getReferralLetter(ctx.params.letterId);
      auditCtx(ctx, { action: "referral_letter.viewed", resource_type: "referral_letter", resource_id: row.id, patient_id: row.patient_id });
      return referralLetterView(row);
    },
    { perms: ["consultations:read"] },
  ),

  route(
    "post",
    "/referral-letters/:letterId/cancel",
    (ctx: Ctx) => {
      const row = getReferralLetter(ctx.params.letterId);
      const reason = cancelReason(ctx);
      requireIssuer(ctx, getConsultation(row.consultation_id), row.issued_by.id);
      if (row.cancellation) throw badRequest("This referral letter is already cancelled");
      row.cancellation = { reason, cancelled_by: ctx.actor, cancelled_at: nowIso() };
      auditCtx(ctx, { action: "referral_letter.cancelled", resource_type: "referral_letter", resource_id: row.id, patient_id: row.patient_id, details: { number: row.number } });
      return referralLetterView(row);
    },
    { perms: ["consultations:write"] },
  ),

  route(
    "get",
    "/patients/:patientId/referral-letters",
    (ctx: Ctx) => {
      const p = mustFind(db.patients, ctx.params.patientId, "Patient not found");
      auditCtx(ctx, { action: "referral_letter.listed", patient_id: p.id });
      return db.referralLetters
        .filter((r) => r.patient_id === p.id)
        .sort((a, b) => b.issued_at.localeCompare(a.issued_at) || b.number.localeCompare(a.number))
        .map(referralLetterView);
    },
    { perms: ["consultations:read"] },
  ),
];
