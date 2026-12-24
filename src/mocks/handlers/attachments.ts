/**
 * Patient attachments (guide 3.2), as the backend's `attachment.py`: PDF, JPEG or PNG
 * judged by the first bytes, up to 10 MB, withdrawn rather than deleted. The bytes stay
 * in this tab's memory (sessionStorage is far too small); after a reload, a file the
 * demo no longer holds comes back as a one-page PDF saying so.
 */
import type { AttachmentKind } from "@/api/types";
import { badRequest, notFound } from "../lib/errors";
import { created, page, route, type Ctx } from "../lib/http";
import { pdfDocument } from "../lib/pdf";
import { uuid } from "../lib/random";
import { nowIso, today } from "../lib/time";
import { queryBool, Validator } from "../lib/validate";
import { db, type AttachmentRow, type PatientRow } from "../store";
import { mustFind } from "../domain";
import { auditCtx } from "./guards";
import { mergeTables, recordParts, requireNotMerged } from "./patient-chart";
import { getPatient } from "./patients";

const KINDS: readonly AttachmentKind[] = ["outside_report", "imaging", "discharge_summary", "referral_note", "identity", "consent_form", "other"];
const MAX_BYTES = 10 * 1024 * 1024;
const TYPES: [string, number[], string][] = [
  ["application/pdf", [0x25, 0x50, 0x44, 0x46], ".pdf"],
  ["image/jpeg", [0xff, 0xd8, 0xff], ".jpg"],
  ["image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], ".png"],
];

/** Uploaded bytes by attachment id, for this tab's life only. */
const files = new Map<string, Uint8Array<ArrayBuffer>>();

function sniff(bytes: Uint8Array): [string, string] | null {
  for (const [type, magic, ext] of TYPES) {
    if (magic.every((b, i) => bytes[i] === b)) return [type, ext];
  }
  return null;
}

function safeFilename(name: string, ext: string) {
  const stem = name.split(/[/\\]/).pop()!.replace(/\.[^.]*$/, "").replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 100);
  return (stem || "attachment") + ext;
}

async function sha256(bytes: Uint8Array<ArrayBuffer>) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A seeded row's or a forgotten upload's stand-in: a PDF naming the document. */
function standIn(a: AttachmentRow) {
  return pdfDocument(a.title, [
    { text: a.title, size: 14, bold: true },
    { text: a.document_date ? `Dated ${a.document_date}` : "Undated", gap: 8 },
    { text: "Demo data: the mock API keeps uploaded files only until the page is reloaded.", gap: 16 },
  ]);
}

const listOf = (patientId: string, withdrawn: boolean) =>
  db.attachments
    .filter((a) => a.patient_id === patientId && (withdrawn || !a.withdrawal))
    .sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at));

recordParts.attachments = (p: PatientRow) => listOf(p.id, false);
mergeTables.patient_attachments = () => db.attachments;

const getAttachment = (id: string) => mustFind(db.attachments, id, "Attachment not found");

export const attachmentHandlers = [
  route(
    "get",
    "/patients/:patientId/attachments",
    (ctx: Ctx) => {
      const p = getPatient(ctx.params.patientId);
      auditCtx(ctx, { action: "attachment.listed", resource_type: "patient", resource_id: p.id, patient_id: p.id });
      return page(ctx, listOf(p.id, queryBool(ctx.query, "include_withdrawn")), (a) => a);
    },
    { perms: ["attachments:read"] },
  ),

  route(
    "post",
    "/patients/:patientId/attachments",
    async (ctx: Ctx) => {
      const file = ctx.body.file;
      const v = new Validator(ctx.body);
      if (!(file instanceof File)) v.push("missing", ["file"], "Field required", null);
      const kind = v.oneOf("kind", KINDS, { required: true });
      const title = v.str("title", { required: true, min: 2, max: 200 });
      const documentDate = v.day("document_date");
      if (documentDate && documentDate > today()) {
        v.push("value_error", ["document_date"], "Value error, The document date can't be in the future", documentDate);
      }
      v.done();
      const p = getPatient(ctx.params.patientId);
      requireNotMerged(p);
      const bytes = new Uint8Array(await (file as File).arrayBuffer());
      if (bytes.length === 0) throw badRequest("The file is empty");
      if (bytes.length > MAX_BYTES) throw badRequest("The file is larger than 10 MB");
      const type = sniff(bytes);
      if (!type) throw badRequest("The file isn't a PDF, JPEG or PNG");
      const row: AttachmentRow = {
        id: uuid(),
        patient_id: p.id,
        kind: kind!,
        title: title!,
        document_date: documentDate ?? null,
        filename: safeFilename((file as File).name, type[1]),
        content_type: type[0],
        size_bytes: bytes.length,
        sha256: await sha256(bytes),
        uploaded_by: ctx.actor,
        uploaded_at: nowIso(),
        withdrawal: null,
      };
      files.set(row.id, bytes);
      db.attachments.push(row);
      auditCtx(ctx, { action: "attachment.uploaded", resource_type: "attachment", resource_id: row.id, patient_id: p.id, details: { kind: row.kind, size_bytes: row.size_bytes } });
      return created(row);
    },
    { perms: ["attachments:write"] },
  ),

  route(
    "get",
    "/attachments/:attachmentId",
    (ctx: Ctx) => {
      const a = getAttachment(ctx.params.attachmentId);
      auditCtx(ctx, { action: "attachment.viewed", resource_type: "attachment", resource_id: a.id, patient_id: a.patient_id });
      return a;
    },
    { perms: ["attachments:read"] },
  ),

  route(
    "get",
    "/attachments/:attachmentId/file",
    async (ctx: Ctx) => {
      const a = getAttachment(ctx.params.attachmentId);
      const kept = files.get(a.id);
      const bytes = kept ?? standIn(a);
      if (!bytes) throw notFound("The file of this attachment is missing");
      const type = kept ? a.content_type : "application/pdf";
      const name = kept ? a.filename : a.filename.replace(/\.[^.]*$/, ".pdf");
      auditCtx(ctx, { action: "attachment.downloaded", resource_type: "attachment", resource_id: a.id, patient_id: a.patient_id });
      return new Response(bytes, {
        headers: {
          "Content-Type": type,
          "Content-Disposition": `attachment; filename="${name}"`,
          "X-Content-SHA256": kept ? a.sha256 : await sha256(bytes),
        },
      });
    },
    { perms: ["attachments:read"] },
  ),

  route(
    "post",
    "/attachments/:attachmentId/withdraw",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const reason = v.str("reason", { required: true, min: 3, max: 500 });
      v.done();
      const a = getAttachment(ctx.params.attachmentId);
      if (a.withdrawal) throw badRequest("This attachment was already withdrawn");
      a.withdrawal = { reason: reason!, withdrawn_by: ctx.actor, withdrawn_at: nowIso() };
      auditCtx(ctx, { action: "attachment.withdrawn", resource_type: "attachment", resource_id: a.id, patient_id: a.patient_id });
      return a;
    },
    { perms: ["attachments:read", "attachments:write"] },
  ),
];
