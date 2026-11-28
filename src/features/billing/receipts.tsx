"use client";

import type { Money, PatientRef, PaymentMethod, PaymentReceipt, PersonRef, RefundReceipt } from "@/api/types";
import { Ident, MoneyText } from "@/components/ui";
import { config } from "@/config";
import { paymentMethodLabel } from "@/lib/labels";
import { formatDateTime } from "@/lib/time";
import { PrintRow } from "./print";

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
    <div className="text-sm">
      <div className="border-b border-dashed border-rule-strong pb-2 text-center">
        <p className="font-semibold">{config.hospitalName}</p>
        <p>Payment receipt{data.copy ? " (copy)" : ""}</p>
        <p className="mt-1 text-base font-semibold">
          <Ident>{data.receipt_number}</Ident>
        </p>
        <p className="tabular">{formatDateTime(data.received_at)}</p>
      </div>
      <div className="border-b border-dashed border-rule-strong py-2">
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
      </div>
      <div className="border-b border-dashed border-rule-strong py-2">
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
      </div>
      <div className="pt-2">
        <PrintRow label="Received by">{personName(data.received_by)}</PrintRow>
      </div>
    </div>
  );
}

export function RefundReceiptDocument({ receipt, patient }: { receipt: RefundReceipt; patient: PatientRef | null }) {
  const r = receipt.refund;
  return (
    <div className="text-sm">
      <div className="border-b border-dashed border-rule-strong pb-2 text-center">
        <p className="font-semibold">{config.hospitalName}</p>
        <p>Refund receipt</p>
        <p className="mt-1 text-base font-semibold">
          <Ident>{r.refund_number}</Ident>
        </p>
        <p className="tabular">{formatDateTime(r.refunded_at)}</p>
      </div>
      <div className="border-b border-dashed border-rule-strong py-2">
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
      </div>
      <div className="border-b border-dashed border-rule-strong py-2">
        <PrintRow label="Amount refunded" strong>
          <MoneyText amount={r.amount} currency={receipt.currency} />
        </PrintRow>
        <PrintRow label="Method">{paymentMethodLabel[r.method]}</PrintRow>
        <PrintRow label="Invoice balance after" strong>
          <MoneyText amount={receipt.balance_after} currency={receipt.currency} />
        </PrintRow>
      </div>
      <div className="pt-2">
        <p className="py-0.5">Reason: {r.reason}</p>
        <PrintRow label="Refunded by">{personName(r.refunded_by)}</PrintRow>
      </div>
    </div>
  );
}
