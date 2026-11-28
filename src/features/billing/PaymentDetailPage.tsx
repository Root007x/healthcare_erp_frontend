"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Printer, Undo2 } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  DateTimeText,
  ErrorNotice,
  Ident,
  KeyValues,
  LoadingBlock,
  MoneyText,
  PageHeader,
  Section,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { config } from "@/config";
import { paymentMethodLabel } from "@/lib/labels";
import { toCents } from "@/lib/money";
import { useInvoice, usePayment } from "./api";
import { PrintSheet, ReceiptPaper, printNow } from "./print";
import { PaymentReceiptDocument, personName, type ReceiptData } from "./receipts";
import { RefundDialog } from "./RefundDialog";

export function PaymentDetailPage() {
  return (
    <Guard all={["billing:read"]}>
      <PaymentDetail />
    </Guard>
  );
}

function PaymentDetail() {
  const { paymentId } = useParams<{ paymentId: string }>();
  const { can } = useAuth();
  const { data: payment, error, refetch } = usePayment(paymentId);
  const invoiceQuery = useInvoice(payment?.invoice_id);
  const invoice = invoiceQuery.data;
  const [refunding, setRefunding] = useState(false);

  if (error && !payment) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!payment) return <LoadingBlock label="Opening the payment" />;

  // The response's currency; before one is at hand, the configured one.
  const currency = invoice?.currency ?? payment.currency ?? config.currency;
  const invoiceNumber = invoice?.number ?? payment.invoice_number;
  const refundReason = toCents(payment.refundable) <= 0n ? "Nothing is left to refund on this payment." : null;

  const reprint: ReceiptData = {
    receipt_number: payment.receipt_number,
    amount: payment.amount,
    method: payment.method,
    reference: payment.reference,
    received_by: payment.received_by,
    received_at: payment.received_at,
    invoice_number: invoiceNumber ?? "",
    invoice_total: invoice?.total ?? "",
    currency,
    copy: true,
  };

  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title={
            <span className="inline-flex flex-wrap items-baseline gap-x-3">
              <span>Payment</span>
              <Ident copy>{payment.receipt_number}</Ident>
            </span>
          }
          back={{ href: `/billing/invoices/${payment.invoice_id}`, label: invoiceNumber ? `Invoice ${invoiceNumber}` : "Invoice" }}
          meta={
            invoice ? (
              <span>
                <Link href={`/patients/${invoice.patient.id}`} className="font-semibold text-ink hover:underline">
                  {invoice.patient.full_name}
                </Link>{" "}
                <Ident>{invoice.patient.patient_number}</Ident>
              </span>
            ) : undefined
          }
          actions={
            <>
              <Button
                icon={<Printer className="size-4" />}
                onClick={printNow}
                disabledReason={
                  invoice ? null : invoiceQuery.error ? "The invoice couldn't be loaded." : "Loading the invoice…"
                }
              >
                Print receipt
              </Button>
              {can("billing:refund") && (
                <Button
                  variant="quiet-danger"
                  icon={<Undo2 className="size-4" />}
                  disabledReason={refundReason}
                  onClick={() => setRefunding(true)}
                >
                  Refund payment
                </Button>
              )}
            </>
          }
        />

        {error && <ErrorNotice error={error} onRetry={() => refetch()} className="mb-4" compact />}
        {invoiceQuery.error && !invoice && (
          <ErrorNotice error={invoiceQuery.error} onRetry={() => invoiceQuery.refetch()} className="mb-4" compact />
        )}

        <Section title="Payment">
          <KeyValues
            columns={3}
            items={[
              { label: "Amount", value: <MoneyText amount={payment.amount} currency={currency} strong /> },
              { label: "Refunded", value: <MoneyText amount={payment.refunded} currency={currency} /> },
              { label: "Can still be refunded", value: <MoneyText amount={payment.refundable} currency={currency} /> },
              { label: "Method", value: paymentMethodLabel[payment.method] },
              { label: "Reference", value: payment.reference ? <Ident copy>{payment.reference}</Ident> : null },
              {
                label: "Invoice",
                value: invoiceNumber ? (
                  <Link href={`/billing/invoices/${payment.invoice_id}`} className="hover:underline">
                    <Ident>{invoiceNumber}</Ident>
                  </Link>
                ) : null,
              },
              { label: "Received", value: <DateTimeText iso={payment.received_at} /> },
              { label: "Received by", value: personName(payment.received_by) },
            ]}
          />
        </Section>

        <Section title="Refunds" className="mt-5">
          {payment.refunds.length === 0 ? (
            <p className="text-sm text-ink-2">No refunds on this payment.</p>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH>Refund</TH>
                  <TH>When</TH>
                  <TH>Method</TH>
                  <TH>Reason</TH>
                  <TH>By</TH>
                  <TH align="right">Amount</TH>
                </tr>
              </THead>
              <TBody>
                {payment.refunds.map((r) => (
                  <TR key={r.id}>
                    <TD>
                      <Ident>{r.refund_number}</Ident>
                    </TD>
                    <TD>
                      <DateTimeText iso={r.refunded_at} />
                    </TD>
                    <TD>{paymentMethodLabel[r.method]}</TD>
                    <TD className="max-w-[40ch]">{r.reason}</TD>
                    <TD>{r.refunded_by?.full_name || r.refunded_by?.email}</TD>
                    <TD align="right">
                      <MoneyText amount={r.amount} currency={currency} />
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Section>
      </div>

      {invoice && (
        <PrintSheet>
          <ReceiptPaper>
            <PaymentReceiptDocument data={reprint} patient={invoice.patient} />
          </ReceiptPaper>
        </PrintSheet>
      )}

      {refunding && (
        <RefundDialog
          payment={payment}
          invoiceNumber={invoiceNumber ?? null}
          patient={invoice?.patient ?? null}
          currency={currency}
          onClose={() => setRefunding(false)}
        />
      )}
    </>
  );
}
