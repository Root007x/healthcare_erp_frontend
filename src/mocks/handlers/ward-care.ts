/**
 * Ward notes and the fluid chart (guide 3.15), as the backend's `ward_care.py`:
 * append-only. A note is corrected by a new one from its author, a fluid entry withdrawn
 * by whoever recorded it; new entries only while the patient is admitted. Every read is
 * audited.
 */
import type { FluidChart, FluidDay, FluidEntry, FluidKind, WardNote, WardNoteKind } from "@/api/types";
import { actingDoctorId } from "../domain";
import { badRequest, forbidden, notFound } from "../lib/errors";
import { created, page, route, type Ctx } from "../lib/http";
import { uuid } from "../lib/random";
import { dayOf, nowIso, parseInstant } from "../lib/time";
import { queryBool, Validator } from "../lib/validate";
import type { AdmissionRow } from "../store";
import { getAdmission, requireAdmitted } from "./admissions";
import { auditCtx } from "./guards";

const INTAKE: readonly FluidKind[] = ["oral", "intravenous", "tube_feed", "other_intake"];
const FLUIDS: readonly FluidKind[] = [...INTAKE, "urine", "vomit", "drain", "stool", "other_output"];
const NOTE_KINDS: readonly WardNoteKind[] = ["round", "nursing"];
export const CARE = { perms: ["inpatient_care:read"] };

/** "As a doctor": the user's own linked, active doctor record, any doctor. */
export function requireAnyDoctor(ctx: Ctx, message = "Only a doctor (an active doctor's linked account) can write this"): string {
  const id = actingDoctorId(ctx.user.id);
  if (!id) throw forbidden(message);
  return id;
}

/** Up to five minutes ahead is clock drift, as elsewhere. */
export function pastInstant(v: Validator, field: string): string | null | undefined {
  const at = v.instant(field);
  if (at && parseInstant(at)! > Date.now() + 5 * 60_000) v.push("value_error", [field], "Value error, can't be in the future", at);
  return at;
}

export function noteView(a: AdmissionRow, n: AdmissionRow["notes"][number]): WardNote {
  return { ...n, corrected: a.notes.some((x) => x.corrects_note_id === n.id) };
}

const fluidView = (f: AdmissionRow["fluids"][number]): FluidEntry => ({ ...f, intake: INTAKE.includes(f.kind) });

export function fluidChart(a: AdmissionRow, withdrawn: boolean): FluidChart {
  const entries = a.fluids
    .filter((f) => withdrawn || !f.withdrawal)
    .sort((x, y) => x.measured_at.localeCompare(y.measured_at) || x.recorded_at.localeCompare(y.recorded_at))
    .map(fluidView);
  const days = new Map<string, FluidDay>();
  for (const f of entries) {
    if (f.withdrawal) continue;
    const day = dayOf(f.measured_at);
    const d = days.get(day) ?? { day, intake_ml: 0, output_ml: 0, balance_ml: 0 };
    d[f.intake ? "intake_ml" : "output_ml"] += f.volume_ml;
    d.balance_ml = d.intake_ml - d.output_ml;
    days.set(day, d);
  }
  return { days: [...days.values()].sort((x, y) => x.day.localeCompare(y.day)), entries };
}

export const wardCareHandlers = [
  route(
    "get",
    "/admissions/:admissionId/notes",
    (ctx: Ctx) => {
      const a = getAdmission(ctx);
      const kind = ctx.query.get("kind");
      auditCtx(ctx, { action: "ward_note.listed", resource_type: "admission", resource_id: a.id, patient_id: a.patient_id });
      const rows = a.notes.filter((n) => !kind || n.kind === kind).sort((x, y) => y.written_at.localeCompare(x.written_at));
      return page(ctx, rows, (n) => noteView(a, n));
    },
    CARE,
  ),

  route(
    "post",
    "/admissions/:admissionId/notes",
    (ctx: Ctx) => {
      const a = getAdmission(ctx);
      const v = new Validator(ctx.body);
      const kind = v.oneOf("kind", NOTE_KINDS, { required: true });
      const text = v.str("text", { required: true, min: 2, max: 4000 });
      const corrects = v.uuid("corrects_note_id");
      v.done();
      if (kind === "round") {
        ctx.require("consultations:write");
        requireAnyDoctor(ctx);
      } else ctx.require("nursing:write");
      if (!corrects) requireAdmitted(a);
      else {
        const original = a.notes.find((n) => n.id === corrects);
        if (!original) throw badRequest("The note being corrected isn't on this stay");
        if (original.author.id !== ctx.user.id || original.kind !== kind) {
          throw forbidden("You can only correct your own notes, by their kind");
        }
      }
      const n = { id: uuid(), kind: kind!, text: text!, corrects_note_id: corrects ?? null, author: ctx.actor, written_at: nowIso() };
      a.notes.push(n);
      auditCtx(ctx, { action: "ward_note.written", resource_type: "ward_note", resource_id: n.id, patient_id: a.patient_id, details: { admission: a.id, kind } });
      return created(noteView(a, n));
    },
    CARE,
  ),

  route(
    "get",
    "/admissions/:admissionId/fluids",
    (ctx: Ctx) => {
      const a = getAdmission(ctx);
      auditCtx(ctx, { action: "fluids.viewed", resource_type: "admission", resource_id: a.id, patient_id: a.patient_id });
      return fluidChart(a, queryBool(ctx.query, "include_entered_in_error"));
    },
    CARE,
  ),

  route(
    "post",
    "/admissions/:admissionId/fluids",
    (ctx: Ctx) => {
      const a = getAdmission(ctx);
      const v = new Validator(ctx.body);
      const kind = v.oneOf("kind", FLUIDS, { required: true });
      const volume = v.int("volume_ml", { required: true, min: 1, max: 10_000 });
      const measured = pastInstant(v, "measured_at");
      const note = v.str("note", { min: 1, max: 300 });
      v.done();
      ctx.require("nursing:write");
      const at = measured ?? nowIso();
      if (parseInstant(at)! < parseInstant(a.admitted_at)!) throw badRequest("This was measured before the patient was admitted");
      requireAdmitted(a);
      const f = { id: uuid(), kind: kind!, volume_ml: volume!, measured_at: at, note: note ?? null, recorded_by: ctx.actor, recorded_at: nowIso(), withdrawal: null };
      a.fluids.push(f);
      auditCtx(ctx, { action: "fluids.recorded", resource_type: "fluid_entry", resource_id: f.id, patient_id: a.patient_id, details: { admission: a.id, kind } });
      return created(fluidView(f));
    },
    CARE,
  ),

  route(
    "post",
    "/admissions/:admissionId/fluids/:entryId/withdrawal",
    (ctx: Ctx) => {
      const a = getAdmission(ctx);
      const v = new Validator(ctx.body);
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      v.done();
      ctx.require("nursing:write");
      const f = a.fluids.find((x) => x.id === ctx.params.entryId);
      if (!f) throw notFound("Fluid entry not found");
      if (f.recorded_by.id !== ctx.user.id) throw forbidden("Only whoever recorded this entry can withdraw it");
      if (f.withdrawal) throw badRequest("This fluid entry was already withdrawn");
      f.withdrawal = { reason: reason!, withdrawn_by: ctx.actor, withdrawn_at: nowIso() };
      auditCtx(ctx, { action: "fluids.withdrawn", resource_type: "fluid_entry", resource_id: f.id, patient_id: a.patient_id });
      return fluidView(f);
    },
    CARE,
  ),
];
