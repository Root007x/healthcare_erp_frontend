/**
 * Printouts as PDFs (guide 3.14). The backend draws them on the hospital's letterhead; the
 * mock writes the same facts as plain text so the app's print buttons have something to
 * open.
 */
import { config } from "@/config";
import type { Invoice } from "@/api/types";
import { creditKindLabel, paymentMethodLabel } from "@/lib/labels";
import { CURRENCY, invoiceFigures, mustFind } from "../domain";
import { route, type Ctx } from "../lib/http";
import { cents, money } from "../lib/money";
import { pdfDocument, pdfResponse, type PdfLine } from "../lib/pdf";
import { db } from "../store";
import { invoiceView, paymentView, purchaseOrderView } from "../views";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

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
];
