"use client";

import type { Money, PatientRef, PaymentMethod, PaymentReceipt, PersonRef, RefundReceipt } from "@/api/types";
import { Ident, MoneyText } from "@/components/ui";
import { config } from "@/config";
import { paymentMethodLabel } from "@/lib/labels";
import { formatDateTime } from "@/lib/time";
import { PrintRow } from "./print";
import Box from "@mui/material/Box";

export { ReceiptPaper } from "./print";

export interface ReceiptData {
  receipt_number: string;
  amount: Money;
  method: PaymentMethod;
  reference: string | null;
  received_by: PersonRef | null;
  received_at: string;
  invoice_number: string;
  invoice_total: Money;
  /** Known only on the receipt returned by the payment itself. */
  balance_after?: Money | null;
  currency: string;
  copy?: boolean;
}

export function receiptData(r: PaymentReceipt): ReceiptData {
  return {
    receipt_number: r.payment.receipt_number,
    amount: r.payment.amount,
    method: r.payment.method,
    reference: r.payment.reference,
    received_by: r.payment.received_by,
    received_at: r.payment.received_at,
    invoice_number: r.invoice_number,
    invoice_total: r.invoice_total,
    balance_after: r.balance_after,
    currency: r.currency,
  };
}

export function personName(person: PersonRef | null | undefined) {
  return person?.full_name || person?.email || "Unknown";
}

/** The receipt itself: same markup on screen and on paper. */
export function PaymentReceiptDocument({ data, patient }: { data: ReceiptData; patient: PatientRef | null }) {
  return (
    <Box sx={{ fontSize: "0.875rem", lineHeight: "1.3rem" }}>
      <Box sx={{ borderBottom: 1, borderStyle: "dashed", borderColor: "outline.strong", pb: 1, textAlign: "center" }}>
        <Box component="p" sx={{ fontWeight: 500 }}>
          {config.hospitalName}
        </Box>
        <p>Payment receipt{data.copy ? " (copy)" : ""}</p>
        <Box component="p" sx={{ mt: 0.5, fontSize: "0.95rem", lineHeight: "1.45rem", fontWeight: 500 }}>
          <Ident>{data.receipt_number}</Ident>
        </Box>
        <Box component="p" sx={{ fontVariantNumeric: "tabular-nums" }}>
          {formatDateTime(data.received_at)}
        </Box>
      </Box>
      <Box sx={{ borderBottom: 1, borderStyle: "dashed", borderColor: "outline.strong", py: 1 }}>
        {patient && (
          <PrintRow label="Patient">
            {patient.full_name} <Ident>{patient.patient_number}</Ident>
          </PrintRow>
        )}
        <PrintRow label="Invoice">
          <Ident>{data.invoice_number}</Ident>
        </PrintRow>
        <PrintRow label="Invoice total">
          <MoneyText amount={data.invoice_total} currency={data.currency} />
        </PrintRow>
      </Box>
      <Box sx={{ borderBottom: 1, borderStyle: "dashed", borderColor: "outline.strong", py: 1 }}>
        <PrintRow label="Amount paid" strong>
          <MoneyText amount={data.amount} currency={data.currency} />
        </PrintRow>
        <PrintRow label="Method">{paymentMethodLabel[data.method]}</PrintRow>
        {data.reference && (
          <PrintRow label="Reference">
            <Ident>{data.reference}</Ident>
          </PrintRow>
        )}
        {data.balance_after !== undefined && data.balance_after !== null && (
          <PrintRow label="Balance after this payment" strong>
            <MoneyText amount={data.balance_after} currency={data.currency} />
          </PrintRow>
        )}
      </Box>
      <Box sx={{ pt: 1 }}>
        <PrintRow label="Received by">{personName(data.received_by)}</PrintRow>
      </Box>
    </Box>
  );
}

export function RefundReceiptDocument({ receipt, patient }: { receipt: RefundReceipt; patient: PatientRef | null }) {
  const r = receipt.refund;
  return (
    <Box sx={{ fontSize: "0.875rem", lineHeight: "1.3rem" }}>
      <Box sx={{ borderBottom: 1, borderStyle: "dashed", borderColor: "outline.strong", pb: 1, textAlign: "center" }}>
        <Box component="p" sx={{ fontWeight: 500 }}>
          {config.hospitalName}
        </Box>
        <p>Refund receipt</p>
        <Box component="p" sx={{ mt: 0.5, fontSize: "0.95rem", lineHeight: "1.45rem", fontWeight: 500 }}>
          <Ident>{r.number}</Ident>
        </Box>
        <Box component="p" sx={{ fontVariantNumeric: "tabular-nums" }}>
          {formatDateTime(r.refunded_at)}
        </Box>
      </Box>
      <Box sx={{ borderBottom: 1, borderStyle: "dashed", borderColor: "outline.strong", py: 1 }}>
        {patient && (
          <PrintRow label="Patient">
            {patient.full_name} <Ident>{patient.patient_number}</Ident>
          </PrintRow>
        )}
        <PrintRow label="Invoice">
          <Ident>{receipt.invoice_number}</Ident>
        </PrintRow>
        <PrintRow label="Original payment">
          <Ident>{receipt.payment_receipt_number}</Ident>
        </PrintRow>
      </Box>
      <Box sx={{ borderBottom: 1, borderStyle: "dashed", borderColor: "outline.strong", py: 1 }}>
        <PrintRow label="Amount refunded" strong>
          <MoneyText amount={r.amount} currency={receipt.currency} />
        </PrintRow>
        <PrintRow label="Method">{paymentMethodLabel[r.method]}</PrintRow>
        <PrintRow label="Invoice balance after" strong>
          <MoneyText amount={receipt.balance_after} currency={receipt.currency} />
        </PrintRow>
      </Box>
      <Box sx={{ pt: 1 }}>
        <Box component="p" sx={{ py: 0.25 }}>
          Reason: {r.reason}
        </Box>
        <PrintRow label="Refunded by">{personName(r.refunded_by)}</PrintRow>
      </Box>
    </Box>
  );
}
