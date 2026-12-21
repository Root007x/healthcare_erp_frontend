"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { CreditNote, Invoice, Payment } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  ButtonLink,
  DateTimeText,
  ErrorNotice,
  Ident,
  InvoiceStatusMark,
  LoadingBlock,
  MoneyText,
  Notice,
  PageHeader,
  PatientIdentity,
  ReasonDialog,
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
import { invoiceStatusLabel, paymentMethodLabel } from "@/lib/labels";
import { formatDateTime } from "@/lib/time";
import { toCents } from "@/lib/money";
import { invalidateAfterMoney, isPharmacyInvoice, useInvoice } from "./api";
import { CancelCreditNoteDialog, CreditNoteDialog, CreditNotesTable, handledBill, lowerReason } from "./creditNotes";
import { PrintRow, PrintSheet, printNow } from "./print";
import { personName } from "./receipts";
import { RefundDialog } from "./RefundDialog";
import { TakePaymentDialog } from "./TakePaymentDialog";
import Box from "@mui/material/Box";
import BlockRounded from "@mui/icons-material/BlockRounded";
import PointOfSaleRounded from "@mui/icons-material/PointOfSaleRounded";
import PrintRounded from "@mui/icons-material/PrintRounded";
import ReceiptLongRounded from "@mui/icons-material/ReceiptLongRounded";
import RemoveCircleOutlineRounded from "@mui/icons-material/RemoveCircleOutlineRounded";

export function InvoiceDetailPage() {
  return (
    <Guard all={["billing:read"]}>
      <InvoiceDetail />
    </Guard>
  );
}

function InvoiceDetail() {
  const { invoiceId } = useParams<{ invoiceId: string }>();
  const { can, user } = useAuth();
  const qc = useQueryClient();
  const { data: inv, error, refetch } = useInvoice(invoiceId);
  const [lowering, setLowering] = useState(false);
  const [cancelling, setCancelling] = useState<CreditNote | null>(null);
  const [paying, setPaying] = useState(false);
  const [voiding, setVoiding] = useState(false);
  const [refunding, setRefunding] = useState<Payment | null>(null);

  if (error && !inv) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!inv) return <LoadingBlock label="Opening the invoice" />;

  const isVoid = inv.status === "void";
  const netPaid = toCents(inv.paid) - toCents(inv.refunded);
  const pharmacy = isPharmacyInvoice(inv);
  const owed = toCents(inv.balance) > 0n;

  const payReason = isVoid ? "This invoice is void." : !owed ? "This invoice is already fully paid." : null;
  const voidReason = isVoid
    ? "This invoice is already void."
    : pharmacy
      ? "It bills dispensed medicines, so it can't be voided. Refund the payment below instead."
      : netPaid > 0n
        ? "Refund the payments on this invoice before voiding it."
        : toCents(inv.covered) > 0n
          ? "Part of it is billed to an insurer or company. Hand that claim back before voiding."
          : null;

  const voidInvoice = async (reason: string) => {
    try {
      await api.post<Invoice>(`/invoices/${inv.id}/void`, { reason });
    } catch (err) {
      // Voiding twice is refused, so after a lost response reload and treat "void" as done (guide 9.3).
      if (isApiError(err) && err.networkError) {
        const { data } = await refetch();
        if (data?.status !== "void") throw err;
      } else {
        if (isApiError(err) && err.status === 400) void refetch();
        throw err;
      }
    }
    invalidateAfterMoney(qc, inv.id);
    toast.success("Invoice voided");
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
              <span>Invoice</span>
              <Ident copy>{inv.number}</Ident>
            </Box>
          }
          back={{ href: "/billing/invoices", label: "Invoices" }}
          meta={
            <>
              <InvoiceStatusMark status={inv.status} />
              <span>
                <TextLink href={`/patients/${inv.patient.id}`} sx={{ fontWeight: 500 }}>
                  {inv.patient.full_name}
                </TextLink>{" "}
                <Ident>{inv.patient.patient_number}</Ident>
              </span>
              <span>
                Issued <DateTimeText iso={inv.issued_at} />
                {inv.issued_by?.full_name && ` by ${inv.issued_by.full_name}`}
              </span>
              {pharmacy && <span>From the pharmacy</span>}
              {inv.appointment_id && <TextLink href={`/appointments/${inv.appointment_id}`}>Open the visit</TextLink>}
            </>
          }
          actions={
            <>
              <Button icon={<PrintRounded sx={{ fontSize: 16 }} />} onClick={printNow}>
                Print invoice
              </Button>
              {/* Guide 3.9: never on a bill you issued, took a payment on or claimed. */}
              {can("billing:discount") && !handledBill(inv, user?.id) && (
                <Button
                  icon={<RemoveCircleOutlineRounded sx={{ fontSize: 16 }} />}
                  disabledReason={lowerReason(inv)}
                  onClick={() => setLowering(true)}
                >
                  Lower the bill
                </Button>
              )}
              {can("billing:refund") && (
                <Button
                  variant="quiet-danger"
                  icon={<BlockRounded sx={{ fontSize: 16 }} />}
                  disabledReason={voidReason}
                  onClick={() => setVoiding(true)}
                >
                  Void invoice
                </Button>
              )}
              {can("billing:collect") && (
                <Button
                  variant="primary"
                  icon={<PointOfSaleRounded sx={{ fontSize: 16 }} />}
                  disabledReason={payReason}
                  onClick={() => setPaying(true)}
                >
                  Take payment
                </Button>
              )}
            </>
          }
        />

        {error && <ErrorNotice error={error} onRetry={() => refetch()} sx={{ mb: 2 }} compact />}

        {isVoid && (
          <Notice
            tone="info"
            title="This invoice is void"
            sx={{ mb: 2.5 }}
            action={
              can("billing:collect") ? (
                <ButtonLink
                  size="sm"
                  href={`/billing/invoices/new?patient=${inv.patient.id}${inv.appointment_id ? `&appointment=${inv.appointment_id}` : ""}`}
                  icon={<ReceiptLongRounded sx={{ fontSize: 16 }} aria-hidden />}
                >
                  Issue a replacement
                </ButtonLink>
              ) : undefined
            }
          >
            {inv.void ? (
              <>
                Reason: {inv.void.reason}. Voided <DateTimeText iso={inv.void.voided_at} />.
              </>
            ) : null}{" "}
            It no longer counts towards the patient&apos;s balance.
          </Notice>
        )}

        <Box
          sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0,1fr) 20rem" }, gap: 2.5 }}
        >
          <Section title="Lines">
            <LinesTable inv={inv} />
          </Section>
          <Section title="Totals">
            <Totals inv={inv} />
          </Section>
        </Box>

        <Section title="Payments" sx={{ mt: 2.5 }}>
          <PaymentsTable inv={inv} onRefund={can("billing:refund") ? setRefunding : undefined} />
        </Section>

        {inv.credit_notes.length > 0 && (
          <Section title="Credit notes" sx={{ mt: 2.5 }}>
            <CreditNotesTable inv={inv} onCancel={can("billing:discount") ? setCancelling : undefined} />
          </Section>
        )}
      </Box>

      <PrintSheet>
        <PrintableInvoice inv={inv} />
      </PrintSheet>

      <TakePaymentDialog invoiceId={paying ? inv.id : null} onClose={() => setPaying(false)} />

      <CreditNoteDialog invoice={lowering ? inv : null} onClose={() => setLowering(false)} />
      <CancelCreditNoteDialog note={cancelling} currency={inv.currency} onClose={() => setCancelling(null)} />

      {refunding && (
        <RefundDialog
          payment={refunding}
          invoiceNumber={inv.number}
          patient={inv.patient}
          currency={inv.currency}
          onClose={() => setRefunding(null)}
        />
      )}

      <ReasonDialog
        open={voiding}
        onOpenChange={setVoiding}
        title={`Void ${inv.number}?`}
        description={<PatientIdentity patient={inv.patient} size="sm" copy={false} />}
        consequence={
          <p>
            Voids the invoice for {inv.patient.full_name} (<Ident>{inv.patient.patient_number}</Ident>), total{" "}
            <MoneyText amount={inv.total} currency={inv.currency} strong />. A voided invoice can&apos;t be paid or
            brought back; issue a new one if the charges were wrong.
          </p>
        }
        confirmLabel="Void invoice"
        onConfirm={voidInvoice}
      />
    </>
  );
}

function LinesTable({ inv }: { inv: Invoice }) {
  return (
    <Table>
      <THead>
        <tr>
          <TH>Item</TH>
          <TH align="right">Unit price</TH>
          <TH align="right">Qty</TH>
          <TH align="right">Amount</TH>
        </tr>
      </THead>
      <TBody>
        {inv.items.map((l) => (
          <TR key={l.position}>
            <TD>
              <Box component="span" sx={{ fontWeight: 500 }}>
                {l.description}
              </Box>
            </TD>
            <TD align="right">
              <MoneyText amount={l.unit_price} currency={inv.currency} />
            </TD>
            <TD align="right">{l.quantity}</TD>
            <TD align="right">
              <MoneyText amount={l.amount} currency={inv.currency} />
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}

function Totals({ inv }: { inv: Invoice }) {
  const hasDiscount = toCents(inv.discount_amount) > 0n;
  const row = { display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 1.5, py: 0.5 } as const;
  return (
    <Box component="dl" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem" }}>
      <Box sx={row}>
        <Box component="dt" sx={{ color: "text.secondary" }}>
          Subtotal
        </Box>
        <dd>
          <MoneyText amount={inv.subtotal} currency={inv.currency} />
        </dd>
      </Box>
      {hasDiscount && (
        <Box sx={{ py: 0.5 }}>
          <Box sx={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 1.5 }}>
            <Box component="dt" sx={{ color: "text.secondary" }}>
              Discount
            </Box>
            <dd>
              <Discount amount={inv.discount_amount} currency={inv.currency} />
            </dd>
          </Box>
          {inv.discount_reason && (
            <Box component="p" sx={{ mt: 0.25, fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
              {inv.discount_reason}
            </Box>
          )}
        </Box>
      )}
      <Box sx={{ ...row, borderTop: 1, borderColor: "divider", fontWeight: 500 }}>
        <dt>Total</dt>
        <dd>
          <MoneyText amount={inv.total} currency={inv.currency} strong />
        </dd>
      </Box>
      {/* Guide 7: balance = total − returned − credited − covered − (paid − refunded). */}
      {takenOff(inv).map((t) => (
        <Box sx={row} key={t.label}>
          <Box component="dt" sx={{ color: "text.secondary" }}>
            {t.label}
          </Box>
          <dd>
            <Discount amount={t.amount} currency={inv.currency} />
          </dd>
        </Box>
      ))}
      {toCents(inv.payer_due) > 0n && (
        <Box component="p" sx={{ py: 0.25, fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
          <MoneyText amount={inv.payer_due} currency={inv.currency} /> of that is still to come from the insurer.
        </Box>
      )}
      <Box sx={row}>
        <Box component="dt" sx={{ color: "text.secondary" }}>
          Paid
        </Box>
        <dd>
          <MoneyText amount={inv.paid} currency={inv.currency} />
        </dd>
      </Box>
      {toCents(inv.refunded) > 0n && (
        <Box sx={row}>
          <Box component="dt" sx={{ color: "text.secondary" }}>
            Refunded
          </Box>
          <dd>
            <MoneyText amount={inv.refunded} currency={inv.currency} />
          </dd>
        </Box>
      )}
      <Box sx={{ ...row, borderTop: 1, borderColor: "outline.strong", pt: 1 }}>
        <Box component="dt" sx={{ fontWeight: 500 }}>
          Balance due
        </Box>
        <dd>
          <MoneyText amount={inv.balance} currency={inv.currency} owed={inv.status !== "void"} sx={{ typography: "h2" }} />
        </dd>
      </Box>
    </Box>
  );
}

/** What came off the total besides payments: medicines given back, credit notes, insurers. */
function takenOff(inv: Invoice): { label: string; amount: string }[] {
  return [
    { label: "Medicines returned", amount: inv.returned },
    { label: "Credit notes", amount: inv.credited },
    { label: "Covered by insurer or company", amount: inv.covered },
  ].filter((t) => toCents(t.amount) > 0n);
}

function Discount({ amount, currency }: { amount: string; currency: string }) {
  return (
    <Box component="span" sx={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
      <span aria-hidden>−</span>
      <Box
        component="span"
        sx={{
          position: "absolute",
          width: "1px",
          height: "1px",
          p: 0,
          m: "-1px",
          overflow: "hidden",
          clip: "rect(0, 0, 0, 0)",
          whiteSpace: "nowrap",
          border: 0,
        }}
      >
        minus{" "}
      </Box>
      <MoneyText amount={amount} currency={currency} />
    </Box>
  );
}

function PaymentsTable({ inv, onRefund }: { inv: Invoice; onRefund?: (p: Payment) => void }) {
  const payments = inv.payments ?? [];
  if (payments.length === 0) {
    return (
      <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
        No payments yet.
      </Box>
    );
  }
  return (
    <Table label="Payments">
      <THead>
        <tr>
          <TH>Receipt</TH>
          <TH>Received</TH>
          <TH>Method</TH>
          <TH>Reference</TH>
          <TH>By</TH>
          <TH align="right">Amount</TH>
          <TH align="right">Refunded</TH>
          {onRefund && (
            <TH>
              <Box
                component="span"
                sx={{
                  position: "absolute",
                  width: "1px",
                  height: "1px",
                  p: 0,
                  m: "-1px",
                  overflow: "hidden",
                  clip: "rect(0, 0, 0, 0)",
                  whiteSpace: "nowrap",
                  border: 0,
                }}
              >
                Actions
              </Box>
            </TH>
          )}
        </tr>
      </THead>
      <TBody>
        {payments.map((p) => (
          <PaymentRows key={p.id} p={p} currency={inv.currency} onRefund={onRefund} />
        ))}
      </TBody>
    </Table>
  );
}

function PaymentRows({ p, currency, onRefund }: { p: Payment; currency: string; onRefund?: (p: Payment) => void }) {
  return (
    <>
      <TR>
        <TD>
          <Box component={Link} href={`/billing/payments/${p.id}`} sx={{ "&:hover": { textDecoration: "underline" } }}>
            <Ident>{p.receipt_number}</Ident>
          </Box>
        </TD>
        <TD>
          <DateTimeText iso={p.received_at} />
        </TD>
        <TD>{paymentMethodLabel[p.method]}</TD>
        <TD>
          {p.reference ? (
            <Ident>{p.reference}</Ident>
          ) : (
            <Box component="span" sx={{ color: "text.muted" }}>
              –
            </Box>
          )}
        </TD>
        <TD>{personName(p.received_by)}</TD>
        <TD align="right">
          <MoneyText amount={p.amount} currency={currency} />
        </TD>
        <TD align="right">
          {toCents(p.refunded) > 0n ? (
            <MoneyText amount={p.refunded} currency={currency} />
          ) : (
            <Box component="span" sx={{ color: "text.muted" }}>
              –
            </Box>
          )}
        </TD>
        {onRefund && (
          <TD align="right" sx={{ py: 0.75 }}>
            {toCents(p.refundable) > 0n && (
              <Button size="sm" onClick={() => onRefund(p)}>
                Refund
                <Box
                  component="span"
                  sx={{
                    position: "absolute",
                    width: "1px",
                    height: "1px",
                    p: 0,
                    m: "-1px",
                    overflow: "hidden",
                    clip: "rect(0, 0, 0, 0)",
                    whiteSpace: "nowrap",
                    border: 0,
                  }}
                >
                  {" "}
                  {p.receipt_number}
                </Box>
              </Button>
            )}
          </TD>
        )}
      </TR>
      {(p.refunds ?? []).map((r) => (
        <TR key={r.number} sx={{ color: "text.secondary" }}>
          <TD sx={{ pl: 2 }}>
            <Box component="span" sx={{ fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
              Refund{" "}
            </Box>
            <Ident>{r.number}</Ident>
            <Box
              component="span"
              sx={{ mt: 0.25, display: "block", maxWidth: "32ch", fontSize: "0.78rem", lineHeight: "1.1rem" }}
            >
              {r.reason}
            </Box>
          </TD>
          <TD>
            <DateTimeText iso={r.refunded_at} />
          </TD>
          <TD>{paymentMethodLabel[r.method]}</TD>
          <TD>
            <Box component="span" sx={{ color: "text.muted" }}>
              –
            </Box>
          </TD>
          <TD>{personName(r.refunded_by)}</TD>
          <TD align="right" />
          <TD align="right">
            <MoneyText amount={r.amount} currency={currency} />
          </TD>
          {onRefund && <TD />}
        </TR>
      ))}
    </>
  );
}

/* --------------------------------------------------------------- printing */

function PrintableInvoice({ inv }: { inv: Invoice }) {
  const hasDiscount = toCents(inv.discount_amount) > 0n;
  const payments = inv.payments ?? [];
  return (
    <Box sx={{ mx: "auto", width: "100%", maxWidth: "190mm", fontSize: "10pt", lineHeight: 1.375, color: "#000" }}>
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 1.5,
          borderBottom: 1,
          borderColor: "#000",
          pb: 1,
        }}
      >
        <div>
          <Box component="p" sx={{ fontSize: "13pt", fontWeight: 500 }}>
            {config.hospitalName}
          </Box>
          <p>Invoice</p>
        </div>
        <Box sx={{ textAlign: "right" }}>
          <Box component="p" sx={{ fontSize: "12pt", fontWeight: 500 }}>
            <Ident>{inv.number}</Ident>
          </Box>
          <Box component="p" sx={{ fontVariantNumeric: "tabular-nums" }}>
            {formatDateTime(inv.issued_at)}
          </Box>
          <Box component="p" sx={{ fontWeight: 500 }}>
            {invoiceStatusLabel[inv.status]}
          </Box>
        </Box>
      </Box>

      <Box sx={{ py: 1 }}>
        <p>
          <Box component="span" sx={{ fontWeight: 500 }}>
            {inv.patient.full_name}
          </Box>{" "}
          <Ident>{inv.patient.patient_number}</Ident>
        </p>
        {inv.void && <p>Void: {inv.void.reason}</p>}
      </Box>

      <Box component="table" sx={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <Box component="tr" sx={{ borderBottom: 1, borderColor: "#000", textAlign: "left" }}>
            <Box component="th" sx={{ py: 0.5, pr: 1, fontWeight: 500 }}>
              Item
            </Box>
            <Box component="th" sx={{ py: 0.5, pl: 1, textAlign: "right", fontWeight: 500 }}>
              Unit price
            </Box>
            <Box component="th" sx={{ py: 0.5, pl: 1, textAlign: "right", fontWeight: 500 }}>
              Qty
            </Box>
            <Box component="th" sx={{ py: 0.5, pl: 1, textAlign: "right", fontWeight: 500 }}>
              Amount
            </Box>
          </Box>
        </thead>
        <tbody>
          {inv.items.map((l) => (
            <Box
              component="tr"
              key={l.position}
              sx={{ borderBottom: 1, borderColor: "outline.strong", verticalAlign: "top" }}
            >
              <Box component="td" sx={{ py: 0.5, pr: 1 }}>
                {l.description}
              </Box>
              <Box component="td" sx={{ py: 0.5, pl: 1, textAlign: "right" }}>
                <MoneyText amount={l.unit_price} currency={inv.currency} />
              </Box>
              <Box component="td" sx={{ py: 0.5, pl: 1, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                {l.quantity}
              </Box>
              <Box component="td" sx={{ py: 0.5, pl: 1, textAlign: "right" }}>
                <MoneyText amount={l.amount} currency={inv.currency} />
              </Box>
            </Box>
          ))}
        </tbody>
      </Box>

      <Box sx={{ ml: "auto", mt: 1, width: "100%", maxWidth: "80mm" }}>
        <PrintRow label="Subtotal">
          <MoneyText amount={inv.subtotal} currency={inv.currency} />
        </PrintRow>
        {hasDiscount && (
          <PrintRow label={inv.discount_reason ? `Discount (${inv.discount_reason})` : "Discount"}>
            <Discount amount={inv.discount_amount} currency={inv.currency} />
          </PrintRow>
        )}
        <Box sx={{ borderTop: 1, borderColor: "#000" }}>
          <PrintRow label="Total" strong>
            <MoneyText amount={inv.total} currency={inv.currency} />
          </PrintRow>
        </Box>
        {takenOff(inv).map((t) => (
          <PrintRow label={t.label} key={t.label}>
            <Discount amount={t.amount} currency={inv.currency} />
          </PrintRow>
        ))}
        <PrintRow label="Paid">
          <MoneyText amount={inv.paid} currency={inv.currency} />
        </PrintRow>
        {toCents(inv.refunded) > 0n && (
          <PrintRow label="Refunded">
            <MoneyText amount={inv.refunded} currency={inv.currency} />
          </PrintRow>
        )}
        <Box sx={{ borderTop: 1, borderColor: "#000" }}>
          <PrintRow label="Balance due" strong>
            <MoneyText amount={inv.balance} currency={inv.currency} />
          </PrintRow>
        </Box>
      </Box>

      {payments.length > 0 && (
        <Box sx={{ mt: 2 }}>
          <Box component="p" sx={{ fontWeight: 500 }}>
            Payments
          </Box>
          {payments.map((p) => (
            <PrintRow
              key={p.id}
              label={
                <>
                  <Ident>{p.receipt_number}</Ident> {formatDateTime(p.received_at)} {paymentMethodLabel[p.method]}
                  {toCents(p.refunded) > 0n &&
                    (toCents(p.refunded) >= toCents(p.amount) ? " (refunded)" : " (part refunded)")}
                </>
              }
            >
              <MoneyText amount={p.amount} currency={inv.currency} />
            </PrintRow>
          ))}
        </Box>
      )}

      <Box component="p" sx={{ mt: 3, borderTop: 1, borderColor: "outline.strong", pt: 0.5, fontSize: "8pt" }}>
        Issued by {inv.issued_by?.full_name || "the billing desk"}. Printed {formatDateTime(new Date().toISOString())}.
      </Box>
    </Box>
  );
}
