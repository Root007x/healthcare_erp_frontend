/**
 * Consents and refusals (guide 3.2), as the backend's `consent.py`: recorded when signed,
 * printed for the signatures, never changed. The patient withdrawing a granted consent
 * is a withdrawal; a mistaken record is withdrawn as entered in error by its recorder.
 */
import { config } from "@/config";
import type { Consent, ConsentDecision, ConsentKind, ConsentSigner, StaffSummary } from "@/api/types";
import { consentKindLabel } from "@/lib/labels";
import { byId, mustFind } from "../domain";
import { badRequest, forbidden } from "../lib/errors";
import { created, route, type Ctx } from "../lib/http";
import { pdfDocument, pdfResponse, type PdfLine } from "../lib/pdf";
import { uuid } from "../lib/random";
import { nowIso, parseInstant } from "../lib/time";
import { queryBool, Validator } from "../lib/validate";
import { db, type ConsentRow, type PatientRow } from "../store";
import { patientRef } from "../views";
import { auditCtx } from "./guards";
import { mergeTables, overviewParts, recordParts, requireNotMerged } from "./patient-chart";
import { getPatient } from "./patients";

const KINDS: readonly ConsentKind[] = ["admission", "surgery", "anaesthesia", "blood_transfusion", "procedure", "other"];
const DECISIONS: readonly ConsentDecision[] = ["granted", "refused"];
const SIGNERS: readonly ConsentSigner[] = ["patient", "representative"];

export function staffSummary(id: string | null): StaffSummary | null {
  const s = id ? byId(db.staff, id) : undefined;
  return s ? { id: s.id, employee_number: s.employee_number, full_name: s.full_name } : null;
}

export function consentView(c: ConsentRow): Consent {
  const { explained_by_id, ...rest } = c;
  const status = c.withdrawal ? (c.withdrawal.entered_in_error ? "entered_in_error" : "withdrawn") : c.decision;
  return { ...rest, status, explained_by: staffSummary(explained_by_id) };
}

/** Latest signed first; a mistaken record only when asked for. */
function consentsOf(patientId: string, mistaken: boolean) {
  return db.consents
    .filter((c) => c.patient_id === patientId && (mistaken || !c.withdrawal?.entered_in_error))
    .sort((a, b) => b.signed_at.localeCompare(a.signed_at));
}

overviewParts.consentsOnFile = (p: PatientRow) =>
  consentsOf(p.id, false)
    .filter((c) => !c.withdrawal)
    .slice(0, 10)
    .map(consentView);
recordParts.consents = (p: PatientRow) => consentsOf(p.id, true).map(consentView);
mergeTables.consents = () => db.consents;

const getConsent = (id: string) => mustFind(db.consents, id, "Consent not found");

export const consentHandlers = [
  route(
    "get",
    "/patients/:patientId/consents",
    (ctx: Ctx) => {
      const p = getPatient(ctx.params.patientId);
      auditCtx(ctx, { action: "consent.listed", resource_type: "patient", resource_id: p.id, patient_id: p.id });
      return consentsOf(p.id, queryBool(ctx.query, "include_entered_in_error")).map(consentView);
    },
    { perms: ["consents:read"] },
  ),

  route(
    "post",
    "/patients/:patientId/consents",
    (ctx: Ctx) => {
      const p = getPatient(ctx.params.patientId);
      const v = new Validator(ctx.body);
      const kind = v.oneOf("kind", KINDS, { required: true });
      const procedure = v.str("procedure", { required: true, min: 3, max: 300 });
      const risks = v.str("risks_explained", { min: 1, max: 2000 });
      const decision = v.oneOf("decision", DECISIONS, { required: true });
      const signedBy = v.oneOf("signed_by", SIGNERS, { notNull: true }) ?? "patient";
      const repName = v.str("representative_name", { min: 2, max: 100 });
      const repRel = v.str("representative_relationship", { min: 2, max: 50 });
      const witness = v.str("witness_name", { min: 2, max: 100 });
      const explainedBy = v.uuid("explained_by_id");
      const signedAt = v.instant("signed_at");
      const admissionId = v.uuid("admission_id");
      const appointmentId = v.uuid("appointment_id");
      if (signedAt && parseInstant(signedAt)! > Date.now() + 5 * 60_000) {
        v.push("value_error", ["signed_at"], "Value error, can't be in the future", signedAt);
      }
      if (!v.errors.length) {
        const named = repName != null;
        if (named !== (repRel != null)) v.rule("representative_name and representative_relationship go together");
        else if (named !== (signedBy === "representative")) v.rule("a representative is named when, and only when, one signs");
      }
      v.done();
      requireNotMerged(p);
      if (explainedBy) {
        const s = byId(db.staff, explainedBy);
        if (!s || !s.is_active) throw badRequest("The clinician who explained it isn't an active staff member");
      }
      if (admissionId) throw badRequest("That admission isn't one of this patient's");
      if (appointmentId) {
        const a = byId(db.appointments, appointmentId);
        if (!a || a.patient_id !== p.id) throw badRequest("That appointment isn't one of this patient's");
      }
      const now = nowIso();
      const row: ConsentRow = {
        id: uuid(),
        patient_id: p.id,
        kind: kind!,
        procedure: procedure!,
        risks_explained: risks ?? null,
        decision: decision!,
        signed_by: signedBy,
        representative_name: repName ?? null,
        representative_relationship: repRel ?? null,
        witness_name: witness ?? null,
        explained_by_id: explainedBy ?? null,
        signed_at: signedAt ?? now,
        admission_id: null,
        appointment_id: appointmentId ?? null,
        withdrawal: null,
        recorded_by: ctx.actor,
        recorded_at: now,
      };
      db.consents.push(row);
      auditCtx(ctx, {
        action: "consent.recorded",
        resource_type: "consent",
        resource_id: row.id,
        patient_id: p.id,
        details: { kind: row.kind, decision: row.decision, signed_by: row.signed_by },
      });
      return created(consentView(row));
    },
    { perms: ["consents:write", "consents:read"] },
  ),

  route(
    "get",
    "/consents/:consentId",
    (ctx: Ctx) => {
      const c = getConsent(ctx.params.consentId);
      auditCtx(ctx, { action: "consent.viewed", resource_type: "consent", resource_id: c.id, patient_id: c.patient_id });
      return consentView(c);
    },
    { perms: ["consents:read"] },
  ),

  route(
    "get",
    "/consents/:consentId/pdf",
    (ctx: Ctx) => {
      const c = consentView(getConsent(ctx.params.consentId));
      const p = patientRef(c.patient_id);
      const refused = c.decision === "refused";
      const lines: PdfLine[] = [
        { text: config.hospitalName, size: 16, bold: true },
        { text: refused ? `Refusal of ${consentKindLabel[c.kind].toLowerCase()}` : `Consent to ${consentKindLabel[c.kind].toLowerCase()}`, size: 12, gap: 6 },
        { text: `${c.signed_at.slice(0, 16).replace("T", " ")}`, size: 9, rule: true },
        { text: `Patient: ${p.full_name} (${p.patient_number})`, gap: 8 },
        { text: `For: ${c.procedure}`, gap: 6 },
        ...(c.risks_explained ? [{ text: `Risks explained: ${c.risks_explained}`.slice(0, 110), gap: 4 }] : []),
        ...(c.explained_by ? [{ text: `Explained by: ${c.explained_by.full_name}`, gap: 4 }] : []),
        {
          text: refused
            ? "I have had the above explained to me and I DO NOT consent to it."
            : "I have had the above explained to me and I consent to it.",
          bold: true,
          gap: 14,
        },
        {
          text: c.signed_by === "representative" ? `Signed by: ${c.representative_name} (${c.representative_relationship})` : "Signed by the patient",
          gap: 24,
        },
        { text: "Signature: ______________________________", gap: 18 },
        { text: `Witness: ${c.witness_name ?? "______________________________"}`, gap: 18 },
        ...(c.withdrawal
          ? [{ text: c.withdrawal.entered_in_error ? "RECORDED BY MISTAKE - NOT VALID" : `WITHDRAWN by the patient: ${c.withdrawal.reason}`, bold: true, gap: 14 }]
          : []),
      ];
      auditCtx(ctx, { action: "consent.printed", resource_type: "consent", resource_id: c.id, patient_id: c.patient_id });
      return pdfResponse(pdfDocument(`Consent ${p.patient_number}`, lines), `consent-${p.patient_number}.pdf`);
    },
    { perms: ["consents:read"] },
  ),

  route(
    "post",
    "/consents/:consentId/withdraw",
    (ctx: Ctx) => {
      ctx.require("consents:read");
      const v = new Validator(ctx.body);
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      const mistaken = v.bool("entered_in_error", { notNull: true }) ?? false;
      v.done();
      const c = getConsent(ctx.params.consentId);
      if (c.withdrawal) throw badRequest("This consent was already withdrawn");
      if (mistaken && c.recorded_by.id !== ctx.user.id) {
        throw forbidden("Only whoever recorded this consent can mark it as entered in error");
      }
      if (!mistaken && c.decision !== "granted") {
        throw badRequest("Only a granted consent can be withdrawn; record a new consent instead");
      }
      c.withdrawal = { entered_in_error: mistaken, reason: reason!, withdrawn_by: ctx.actor, withdrawn_at: nowIso() };
      auditCtx(ctx, {
        action: "consent.withdrawn",
        resource_type: "consent",
        resource_id: c.id,
        patient_id: c.patient_id,
        details: { entered_in_error: mistaken, decision: c.decision },
      });
      return consentView(c);
    },
    { perms: ["consents:write"] },
  ),
];
