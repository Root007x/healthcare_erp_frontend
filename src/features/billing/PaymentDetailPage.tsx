"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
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
  TextLink,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { config } from "@/config";
import { paymentMethodLabel } from "@/lib/labels";
import { toCents } from "@/lib/money";
import { useInvoice, usePayment } from "./api";
import { PrintSheet, ReceiptPaper, printNow } from "./print";
import { PdfButton } from "@/components/print/PdfButton";
import { PaymentReceiptDocument, personName, type ReceiptData } from "./receipts";
import { RefundDialog } from "./RefundDialog";
import Box from "@mui/material/Box";
import UndoRounded from "@mui/icons-material/UndoRounded";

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
  const currency = invoice?.currency ?? config.currency;
  const invoiceNumber = invoice?.number;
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
      <Box sx={{ "@media print": { display: "none" } }}>
        <PageHeader
          title={
            <Box
              component="span"
              sx={{ display: "inline-flex", flexWrap: "wrap", alignItems: "baseline", columnGap: 1.5 }}
            >
              <span>Payment</span>
              <Ident copy>{payment.receipt_number}</Ident>
            </Box>
          }
          back={{
            href: `/billing/invoices/${payment.invoice_id}`,
            label: invoiceNumber ? `Invoice ${invoiceNumber}` : "Invoice",
          }}
          meta={
            invoice ? (
              <span>
                <TextLink href={`/patients/${invoice.patient.id}`} sx={{ fontWeight: 500 }}>
                  {invoice.patient.full_name}
                </TextLink>{" "}
                <Ident>{invoice.patient.patient_number}</Ident>
              </span>
            ) : undefined
          }
          actions={
            <>
              <PdfButton path={`/payments/${payment.id}/pdf`} filename={`receipt-${payment.receipt_number}.pdf`}>
                Print receipt
              </PdfButton>
              {/* The 80 mm slip for a desk's thermal printer, drawn here. */}
              <Button
                variant="ghost"
                onClick={printNow}
                disabledReason={
                  invoice ? null : invoiceQuery.error ? "The invoice couldn't be loaded." : "Loading the invoice…"
                }
              >
                Print slip
              </Button>
              {can("billing:refund") && (
                <Button
                  variant="quiet-danger"
                  icon={<UndoRounded sx={{ fontSize: 16 }} />}
                  disabledReason={refundReason}
                  onClick={() => setRefunding(true)}
                >
                  Refund payment
                </Button>
              )}
            </>
          }
        />

        {error && <ErrorNotice error={error} onRetry={() => refetch()} sx={{ mb: 2 }} compact />}
        {invoiceQuery.error && !invoice && (
          <ErrorNotice error={invoiceQuery.error} onRetry={() => invoiceQuery.refetch()} sx={{ mb: 2 }} compact />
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
                  <Box
                    component={Link}
                    href={`/billing/invoices/${payment.invoice_id}`}
                    sx={{ "&:hover": { textDecoration: "underline" } }}
                  >
                    <Ident>{invoiceNumber}</Ident>
                  </Box>
                ) : null,
              },
              { label: "Received", value: <DateTimeText iso={payment.received_at} /> },
              { label: "Received by", value: personName(payment.received_by) },
            ]}
          />
        </Section>

        <Section title="Refunds" sx={{ mt: 2.5 }}>
          {payment.refunds.length === 0 ? (
            <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
              No refunds on this payment.
            </Box>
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
                  <TR key={r.number}>
                    <TD>
                      <Ident>{r.number}</Ident>
                    </TD>
                    <TD>
                      <DateTimeText iso={r.refunded_at} />
                    </TD>
                    <TD>{paymentMethodLabel[r.method]}</TD>
                    <TD sx={{ maxWidth: "40ch" }}>{r.reason}</TD>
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
      </Box>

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
