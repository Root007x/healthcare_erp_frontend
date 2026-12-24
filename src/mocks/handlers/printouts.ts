/**
 * Printouts as PDFs (guide 3.14). The backend draws them on the hospital's letterhead; the
 * mock writes the same facts as plain text so the app's print buttons have something to
 * open.
 */
import { config } from "@/config";
import type { Invoice } from "@/api/types";
import { creditKindLabel, paymentMethodLabel, routeLabel } from "@/lib/labels";
import { byId, CURRENCY, invoiceFigures, mustFind } from "../domain";
import { badRequest } from "../lib/errors";
import { route, type Ctx } from "../lib/http";
import { cents, money } from "../lib/money";
import { pdfDocument, pdfResponse, type PdfLine } from "../lib/pdf";
import { dayOf, today } from "../lib/time";
import { queryDay, ValidationFailed } from "../lib/validate";
import { db } from "../store";
import { certificateView, claimView, invoiceView, paymentView, payoutView, prescriptionView, purchaseOrderView, referralLetterView } from "../views";
import { readablePayout } from "./doctor-payouts";
import { auditCtx } from "./guards";
import { getPayer } from "./payers";
import { getPrescription } from "./prescriptions";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "21 Dec 2026" from a day. */
function day(d: string) {
  const [y, m, dd] = d.split("-");
  return `${Number(dd)} ${MONTHS[Number(m) - 1]} ${y}`;
}

/** The mock's PDFs don't wrap, so long text is split into lines of about 90 characters. */
function wrap(text: string, width = 90): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      if (line && line.length + word.length + 1 > width) {
        out.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    out.push(line);
  }
  return out;
}

/** "21 Dec 2026, 09:40" from an ISO instant already in hospital time. */
function when(isoTime: string) {
  const [d, t] = isoTime.split("T");
  const [y, m, day] = d.split("-");
  return `${Number(day)} ${MONTHS[Number(m) - 1]} ${y}, ${t.slice(0, 5)}`;
}

function amount(m: string) {
  const [whole, frac] = m.replace("-", "").split(".");
  return `${m.startsWith("-") ? "-" : ""}${CURRENCY} ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${frac}`;
}

const nonZero = (m: string) => cents(m) !== 0;

function letterhead(title: string, number: string, at: string): PdfLine[] {
  return [
    { text: config.hospitalName, size: 16, bold: true },
    { text: title, size: 12, right: number, gap: 6 },
    { text: when(at), size: 9, rule: true },
  ];
}

function patientLines(inv: Invoice): PdfLine[] {
  return [{ text: `Patient: ${inv.patient.full_name} (${inv.patient.patient_number})`, gap: 8 }];
}

export const printoutHandlers = [
  route(
    "get",
    "/invoices/:invoiceId/pdf",
    (ctx: Ctx) => {
      const inv = invoiceView(mustFind(db.invoices, ctx.params.invoiceId, "Invoice not found"));
      const lines: PdfLine[] = [
        ...letterhead(inv.void ? "Invoice - VOID" : "Invoice", inv.number, inv.issued_at),
        ...patientLines(inv),
        { text: "Item", bold: true, right: "Amount", gap: 10, rule: true },
        ...inv.items.map((l) => ({
          text: `${l.description}${l.quantity > 1 ? `  x${l.quantity} at ${amount(l.unit_price)}` : ""}`,
          right: amount(l.amount),
        })),
        { text: "Subtotal", right: amount(inv.subtotal), gap: 8 },
      ];
      if (nonZero(inv.discount_amount)) {
        lines.push({ text: `Discount${inv.discount_reason ? `: ${inv.discount_reason}` : ""}`, right: amount(`-${inv.discount_amount}`) });
      }
      lines.push({ text: "Total", bold: true, right: amount(inv.total) });
      if (nonZero(inv.returned)) lines.push({ text: "Medicines returned", right: amount(`-${inv.returned}`) });
      for (const n of inv.credit_notes.filter((c) => !c.cancellation)) {
        lines.push({ text: `Credit note ${n.number} (${creditKindLabel[n.kind].toLowerCase()})`, right: amount(`-${n.amount}`) });
      }
      if (nonZero(inv.covered)) lines.push({ text: "Covered by insurer or company", right: amount(`-${inv.covered}`) });
      lines.push({ text: "Paid", right: amount(inv.paid) });
      if (nonZero(inv.refunded)) lines.push({ text: "Refunded", right: amount(`-${inv.refunded}`) });
      lines.push({ text: "Balance due", bold: true, size: 12, right: amount(inv.balance), rule: true });
      if (inv.payments.length) {
        lines.push({ text: "Payments", bold: true, gap: 10 });
        for (const p of inv.payments) {
          lines.push({ text: `${p.receipt_number}  ${when(p.received_at)}  ${paymentMethodLabel[p.method]}`, right: amount(p.amount) });
        }
      }
      if (inv.void) lines.push({ text: `Voided ${when(inv.void.voided_at)}: ${inv.void.reason}`, bold: true, gap: 10 });
      lines.push({ text: `Issued by ${inv.issued_by.full_name ?? "staff"}.`, size: 8, gap: 14 });
      return pdfResponse(pdfDocument(`Invoice ${inv.number}`, lines), `invoice-${inv.number}.pdf`);
    },
    { perms: ["billing:read"] },
  ),

  route(
    "get",
    "/payments/:paymentId/pdf",
    (ctx: Ctx) => {
      const row = mustFind(db.payments, ctx.params.paymentId, "Payment not found");
      const p = paymentView(row);
      const invRow = mustFind(db.invoices, row.invoice_id, "Invoice not found");
      const inv = invoiceView(invRow);
      const f = invoiceFigures(invRow);
      // The balance as of this payment, the same on every reprint: later payments and
      // refunds don't count.
      const upTo = db.payments.filter((q) => q.invoice_id === invRow.id && q.received_at <= row.received_at);
      const paid = upTo.reduce((s, q) => s + cents(q.amount), 0);
      const refunded = db.refunds
        .filter((r) => upTo.some((q) => q.id === r.payment_id) && r.refunded_at <= row.received_at)
        .reduce((s, r) => s + cents(r.amount), 0);
      const balance = cents(inv.total) - f.returned - f.credited - f.covered - (paid - refunded);
      const lines: PdfLine[] = [
        ...letterhead("Payment receipt", p.receipt_number, p.received_at),
        ...patientLines(inv),
        { text: `For invoice ${inv.number}`, right: amount(inv.total), gap: 4 },
      ];
      if (f.returned) lines.push({ text: "Medicines returned", right: amount(money(-f.returned)) });
      if (f.credited) lines.push({ text: "Credit notes", right: amount(money(-f.credited)) });
      if (f.covered) lines.push({ text: "Covered by insurer or company", right: amount(money(-f.covered)) });
      lines.push(
        { text: `Received by ${paymentMethodLabel[p.method].toLowerCase()}${p.reference ? ` (${p.reference})` : ""}`, bold: true, size: 12, right: amount(p.amount), gap: 10, rule: true },
        { text: "Balance due after this payment", right: amount(money(Math.max(balance, 0))) },
        { text: `Received by ${p.received_by.full_name ?? "staff"}.`, size: 8, gap: 14 },
      );
      return pdfResponse(pdfDocument(`Receipt ${p.receipt_number}`, lines), `receipt-${p.receipt_number}.pdf`);
    },
    { perms: ["billing:read"] },
  ),

  route("get", "/doctor-payouts/:payoutId/pdf", (ctx: Ctx) => {
    const p = payoutView(readablePayout(ctx, ctx.params.payoutId));
    const lines: PdfLine[] = [
      ...letterhead("Doctor's fee payout", p.number, p.paid_at),
      { text: `Doctor: ${p.doctor.full_name} (${p.doctor.employee_number})`, gap: 8 },
      { text: `Paid by ${paymentMethodLabel[p.method].toLowerCase()}${p.reference ? ` (${p.reference})` : ""}` },
    ];
    if (p.note) lines.push(...wrap(`Note: ${p.note}`).map((text) => ({ text })));
    lines.push(
      { text: "Invoice and service", bold: true, right: "Share", gap: 10, rule: true },
      ...p.lines.map((l, i) => ({ text: `${i + 1}. ${l.invoice_number}  ${l.description}`, right: amount(l.share) })),
      { text: "Paid", bold: true, size: 12, right: amount(p.amount), gap: 6, rule: true },
      { text: `Paid by ${p.paid_by.full_name ?? "staff"}`, gap: 34 },
      { text: `Received by ${p.doctor.full_name}`, gap: 28 },
    );
    return pdfResponse(pdfDocument(`Payout ${p.number}`, lines), `${p.number}.pdf`);
  }),

  route(
    "get",
    "/payers/:payerId/statement/pdf",
    (ctx: Ctx) => {
      const payer = getPayer(ctx.params.payerId);
      const from = queryDay(ctx.query, "claimed_from");
      const to = queryDay(ctx.query, "claimed_to");
      const claims = db.claims
        .filter((c) => c.payer_id === payer.id)
        .filter((c) => (!from || dayOf(c.claimed_at) >= from) && (!to || dayOf(c.claimed_at) <= to))
        .map(claimView)
        .filter((c) => cents(c.outstanding) > 0)
        .sort((a, b) => a.claimed_at.localeCompare(b.claimed_at));
      if (claims.length > 500) throw badRequest("A statement holds at most 500 claims; choose a shorter period");
      // Audited per patient: it names them to someone outside the hospital.
      for (const patientId of new Set(claims.map((c) => c.patient.id))) {
        auditCtx(ctx, { action: "payer.statement_printed", resource_type: "payer", resource_id: payer.id, patient_id: patientId });
      }
      const period = from || to ? [from && `from ${day(from)}`, to && `to ${day(to)}`].filter(Boolean).join(" ") : "all open";
      const lines: PdfLine[] = [
        { text: config.hospitalName, size: 16, bold: true },
        { text: "Statement of claims", size: 12, right: day(today()), gap: 6, rule: true },
        { text: `To: ${payer.name}`, bold: true, gap: 8 },
        ...[payer.contact_person, payer.address].filter((x): x is string => !!x).map((text) => ({ text, size: 9 })),
        { text: `Claims made: ${period}`, gap: 6 },
        { text: "Claim, patient and invoice", bold: true, right: "Outstanding", gap: 10, rule: true },
        ...claims.flatMap((c): PdfLine[] => [
          { text: `${c.number}  ${when(c.claimed_at)}  ${c.patient.full_name} (${c.patient.patient_number})`, right: amount(c.outstanding), gap: 4 },
          {
            text: `Member ${c.member_number}${c.approval_reference ? `, approval ${c.approval_reference}` : ""}, invoice ${c.invoice.number}, claimed ${amount(c.amount)}`,
            size: 8,
          },
        ]),
        ...(claims.length ? [] : [{ text: "Nothing outstanding." }]),
        { text: "Total outstanding", bold: true, size: 12, right: amount(money(claims.reduce((s, c) => s + cents(c.outstanding), 0))), gap: 8, rule: true },
        { text: "Outstanding: what is claimed, less payments received and amounts withdrawn.", size: 8, gap: 14 },
        { text: "Please quote the claim numbers with your payment.", size: 8 },
      ];
      return pdfResponse(pdfDocument(`Statement ${payer.name}`, lines), "statement.pdf");
    },
    { perms: ["claims:settle"] },
  ),

  route(
    "get",
    "/purchase-orders/:orderId/pdf",
    (ctx: Ctx) => {
      ctx.requireAny("purchasing:order", "purchasing:approve", "pharmacy:read");
      const o = purchaseOrderView(mustFind(db.purchaseOrders, ctx.params.orderId, "Purchase order not found"));
      const sup = mustFind(db.suppliers, o.supplier.id, "Supplier not found");
      const lines: PdfLine[] = [
        ...letterhead("Purchase order", o.number, o.approved_at ?? o.created_at),
      ];
      // Only an approved order is one; anything else prints as a draft for checking.
      if (o.status !== "approved") lines.push({ text: `NOT AN ORDER (${o.status})`, bold: true, size: 14, gap: 6 });
      lines.push(
        { text: `To: ${sup.name}`, gap: 8 },
        ...[sup.contact_person, sup.phone, sup.email, sup.address].filter((x): x is string => !!x).map((text) => ({ text, size: 9 })),
        { text: "Medicine", bold: true, right: "Units      Unit cost", gap: 10, rule: true },
        ...o.lines.map((l) => ({
          text: [l.medicine.name, l.medicine.strength].filter(Boolean).join(" "),
          right: `${String(l.quantity).padStart(5)}  ${(l.unit_cost ? amount(l.unit_cost) : "to agree").padStart(17)}`,
        })),
      );
      if (o.ordered_value) lines.push({ text: "Order value", bold: true, right: amount(o.ordered_value), gap: 6 });
      if (o.note) lines.push({ text: `Note: ${o.note}`, gap: 8 });
      lines.push({
        text: o.approved_by ? `Approved by ${o.approved_by.full_name ?? "staff"}.` : `Written by ${o.created_by.full_name ?? "staff"}.`,
        size: 8,
        gap: 14,
      });
      return pdfResponse(pdfDocument(`Purchase order ${o.number}`, lines), `${o.number}.pdf`);
    },
  ),

  route(
    "get",
    "/prescriptions/:prescriptionId/pdf",
    (ctx: Ctx) => {
      const paper = ctx.query.get("paper");
      if (paper && !["a4", "a5"].includes(paper.toLowerCase())) {
        throw new ValidationFailed([
          { type: "literal_error", loc: ["query", "paper"], msg: "Input should be 'a4', 'a5', 'A4' or 'A5'", input: paper, ctx: { expected: "'a4', 'a5', 'A4' or 'A5'" } },
        ]);
      }
      const rx = prescriptionView(getPrescription(ctx.params.prescriptionId));
      auditCtx(ctx, { action: "prescription.printed", resource_type: "prescription", resource_id: rx.id, patient_id: rx.patient.id });
      const doctor = byId(db.staff, rx.doctor.id)?.doctor;
      const credentials = [doctor?.qualifications, doctor && `Reg. ${doctor.medical_registration_number}`].filter(Boolean).join(", ");
      // The complaint, diagnosis and follow-up are the doctor's; the pharmacy gets the medicines alone.
      const visit = ctx.can("consultations:read") ? byId(db.consultations, rx.consultation_id)?.versions.at(-1) : undefined;
      const para = (text: string, gap = 6): PdfLine[] => wrap(text).map((t, i) => ({ text: t, gap: i === 0 ? gap : 0 }));
      const lines: PdfLine[] = [
        { text: config.hospitalName, size: 16, bold: true },
        { text: rx.doctor.full_name, bold: true, gap: 6 },
        ...(credentials ? [{ text: credentials, size: 9 }] : []),
        { text: "Prescription", size: 12, right: when(rx.issued_at), gap: 8, rule: true },
      ];
      if (rx.cancellation) lines.push({ text: `CANCELLED ${when(rx.cancellation.cancelled_at)}: not to be dispensed`, bold: true, size: 14, gap: 6 });
      lines.push(
        { text: `Patient: ${rx.patient.full_name} (${rx.patient.patient_number})`, gap: 8 },
        { text: `Prescription ID: ${rx.id}`, size: 9 },
      );
      if (visit) {
        lines.push(...para(`Complaint: ${visit.chief_complaint}`));
        if (visit.diagnoses.length) {
          lines.push(...para(`Diagnosis: ${visit.diagnoses.map((d) => `${d.description}${d.icd10_code ? ` (${d.icd10_code})` : ""}${d.kind === "provisional" ? " [provisional]" : ""}`).join("; ")}`));
        }
      }
      lines.push({ text: "Rx", size: 14, bold: true, gap: 10 });
      rx.items.forEach((m, i) => {
        const days = m.duration_days ? `${m.duration_days} ${m.duration_days === 1 ? "day" : "days"}` : "until reviewed";
        lines.push(
          { text: `${i + 1}. ${m.medicine.name} ${m.medicine.strength ?? ""}`.trim(), bold: true, gap: 6 },
          { text: `    ${m.dose}, ${m.frequency}, ${routeLabel[m.route].toLowerCase()}, ${days}. Total ${m.quantity}.` },
        );
        if (m.instructions) lines.push(...para(`    ${m.instructions}`, 0));
      });
      if (rx.notes) lines.push(...para(`Advice: ${rx.notes}`, 10));
      if (visit?.follow_up_date || visit?.follow_up_instructions) {
        lines.push(...para(`Follow-up: ${[visit.follow_up_date && day(visit.follow_up_date), visit.follow_up_instructions].filter(Boolean).join(". ")}`, 10));
      }
      lines.push({ text: rx.doctor.full_name, bold: true, gap: 28 }, { text: "Signature", size: 8 });
      return pdfResponse(pdfDocument("Prescription", lines), `prescription_${rx.patient.patient_number}.pdf`);
    },
    { perms: ["prescriptions:read"] },
  ),

  route(
    "get",
    "/certificates/:certificateId/pdf",
    (ctx: Ctx) => {
      ctx.require("consultations:read");
      const c = certificateView(mustFind(db.certificates, ctx.params.certificateId, "Certificate not found"));
      const visit = byId(db.appointments, mustFind(db.consultations, c.consultation_id, "Consultation not found").appointment_id)!;
      const lines: PdfLine[] = [...letterhead("Medical certificate", c.number, c.issued_at)];
      if (c.cancellation) lines.push({ text: "NOT VALID: this certificate was cancelled", bold: true, size: 14, gap: 6 });
      const who = `${c.patient.full_name} (${c.patient.patient_number})`;
      const statement =
        c.kind === "sick_leave"
          ? `This is to certify that ${who} was examined on ${day(visit.queue_date)} and is unfit for work or study from ${day(c.unfit_from!)} to ${day(c.unfit_until!)}, both days included.`
          : c.kind === "fitness"
            ? `This is to certify that ${who} was examined on ${day(visit.queue_date)}${c.unfit_from ? `, was unfit from ${day(c.unfit_from)} to ${day(c.unfit_until!)},` : ""} and is fit to resume work or study from ${day(c.fit_from!)}.`
            : `This is to certify that ${who} attended the hospital for a consultation on ${day(visit.queue_date)}.`;
      lines.push(...wrap(statement).map((text, i) => ({ text, gap: i === 0 ? 10 : 0 })));
      if (c.diagnosis) lines.push(...wrap(`Diagnosis: ${c.diagnosis}`).map((text, i) => ({ text, gap: i === 0 ? 8 : 0 })));
      if (c.remarks) lines.push(...wrap(`Remarks: ${c.remarks}`).map((text, i) => ({ text, gap: i === 0 ? 8 : 0 })));
      lines.push({ text: c.doctor.full_name, bold: true, gap: 28 }, { text: "Signature and seal", size: 8 });
      return pdfResponse(pdfDocument(`Medical certificate ${c.number}`, lines), `${c.number}.pdf`);
    },
  ),

  route(
    "get",
    "/referral-letters/:letterId/pdf",
    (ctx: Ctx) => {
      ctx.require("consultations:read");
      const l = referralLetterView(mustFind(db.referralLetters, ctx.params.letterId, "Referral letter not found"));
      const lines: PdfLine[] = [...letterhead(l.urgency === "urgent" ? "URGENT referral letter" : "Referral letter", l.number, l.issued_at)];
      if (l.cancellation) lines.push({ text: "NOT VALID: this letter was cancelled", bold: true, size: 14, gap: 6 });
      lines.push(
        { text: `To: ${l.referred_to}`, gap: 8 },
        { text: `Patient: ${l.patient.full_name} (${l.patient.patient_number})` },
      );
      lines.push(...wrap(`Reason for referral: ${l.reason}`).map((text, i) => ({ text, gap: i === 0 ? 10 : 0 })));
      lines.push(...wrap(`Diagnosis: ${l.diagnosis ?? "None recorded"}`).map((text, i) => ({ text, gap: i === 0 ? 8 : 0 })));
      if (l.clinical_summary) lines.push(...wrap(`Clinical summary: ${l.clinical_summary}`).map((text, i) => ({ text, gap: i === 0 ? 8 : 0 })));
      lines.push({ text: l.doctor.full_name, bold: true, gap: 28 }, { text: "Signature and seal", size: 8 });
      return pdfResponse(pdfDocument(`Referral letter ${l.number}`, lines), `${l.number}.pdf`);
    },
  ),
];
