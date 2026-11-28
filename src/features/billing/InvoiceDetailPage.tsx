"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Ban, HandCoins, Printer, ReceiptText } from "lucide-react";
import { api, isApiError } from "@/api/client";
import type { Payment } from "@/api/types";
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
  TH,
  THead,
  TR,
} from "@/components/ui";
import { config } from "@/config";
import { invoiceStatusLabel, paymentMethodLabel } from "@/lib/labels";
import { formatDateTime } from "@/lib/time";
import { toCents } from "@/lib/money";
import { invalidateAfterMoney, isPharmacyInvoice, useInvoice, type BillingInvoice } from "./api";
import { PrintRow, PrintSheet, printNow } from "./print";
import { personName } from "./receipts";
import { RefundDialog } from "./RefundDialog";
import { TakePaymentDialog } from "./TakePaymentDialog";

export function InvoiceDetailPage() {
  return (
    <Guard all={["billing:read"]}>
      <InvoiceDetail />
    </Guard>
  );
}

function InvoiceDetail() {
  const { invoiceId } = useParams<{ invoiceId: string }>();
  const { can } = useAuth();
  const qc = useQueryClient();
  const { data: inv, error, refetch } = useInvoice(invoiceId);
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
        : null;

  const voidInvoice = async (reason: string) => {
    try {
      await api.post<BillingInvoice>(`/invoices/${inv.id}/void`, { reason });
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
      <div className="print:hidden">
        <PageHeader
          title={
            <span className="inline-flex flex-wrap items-baseline gap-x-3">
              <span>Invoice</span>
              <Ident copy>{inv.number}</Ident>
            </span>
          }
          back={{ href: "/billing/invoices", label: "Invoices" }}
          meta={
            <>
              <InvoiceStatusMark status={inv.status} />
              <span>
                <Link href={`/patients/${inv.patient.id}`} className="font-semibold text-ink hover:underline">
                  {inv.patient.full_name}
                </Link>{" "}
                <Ident>{inv.patient.patient_number}</Ident>
              </span>
              <span>
                Issued <DateTimeText iso={inv.issued_at} />
                {inv.issued_by?.full_name && ` by ${inv.issued_by.full_name}`}
              </span>
              {pharmacy && <span>From the pharmacy</span>}
              {inv.appointment_id && (
                <Link href={`/appointments/${inv.appointment_id}`} className="hover:underline">
                  Open the visit
                </Link>
              )}
            </>
          }
          actions={
            <>
              <Button icon={<Printer className="size-4" />} onClick={printNow}>
                Print invoice
              </Button>
              {can("billing:refund") && (
                <Button
                  variant="quiet-danger"
                  icon={<Ban className="size-4" />}
                  disabledReason={voidReason}
                  onClick={() => setVoiding(true)}
                >
                  Void invoice
                </Button>
              )}
              {can("billing:collect") && (
                <Button
                  variant="primary"
                  icon={<HandCoins className="size-4" />}
                  disabledReason={payReason}
                  onClick={() => setPaying(true)}
                >
                  Take payment
                </Button>
              )}
            </>
          }
        />

        {error && <ErrorNotice error={error} onRetry={() => refetch()} className="mb-4" compact />}

        {isVoid && (
          <Notice
            tone="info"
            title="This invoice is void"
            className="mb-5"
            action={
              can("billing:collect") ? (
                <ButtonLink
                  size="sm"
                  href={`/billing/invoices/new?patient=${inv.patient.id}${inv.appointment_id ? `&appointment=${inv.appointment_id}` : ""}`}
                  icon={<ReceiptText className="size-4" aria-hidden />}
                >
                  Issue a replacement
                </ButtonLink>
              ) : undefined
            }
          >
            {inv.void_reason ? <>Reason: {inv.void_reason}. </> : null}
            {inv.voided_at && (
              <>
                Voided <DateTimeText iso={inv.voided_at} />.
              </>
            )}{" "}
            It no longer counts towards the patient&apos;s balance.
          </Notice>
        )}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <Section title="Lines">
            <LinesTable inv={inv} />
          </Section>
          <Section title="Totals">
            <Totals inv={inv} />
          </Section>
        </div>

        <Section title="Payments" className="mt-5">
          <PaymentsTable inv={inv} onRefund={can("billing:refund") ? setRefunding : undefined} />
        </Section>
      </div>

      <PrintSheet>
        <PrintableInvoice inv={inv} />
      </PrintSheet>

      <TakePaymentDialog invoiceId={paying ? inv.id : null} onClose={() => setPaying(false)} />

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
            <MoneyText amount={inv.total} currency={inv.currency} strong />. A voided invoice can&apos;t be paid or brought
            back; issue a new one if the charges were wrong.
          </p>
        }
        confirmLabel="Void invoice"
        onConfirm={voidInvoice}
      />
    </>
  );
}

function LinesTable({ inv }: { inv: BillingInvoice }) {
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
          <TR key={l.id}>
            <TD>
              <span className="font-semibold">{l.description}</span>
              {l.code && (
                <span className="ml-2 text-ink-3">
                  <Ident>{l.code}</Ident>
                </span>
              )}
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

function Totals({ inv }: { inv: BillingInvoice }) {
  const hasDiscount = toCents(inv.discount_amount) > 0n;
  const row = "flex items-baseline justify-between gap-3 py-1";
  return (
    <dl className="text-sm">
      <div className={row}>
        <dt className="text-ink-2">Subtotal</dt>
        <dd>
          <MoneyText amount={inv.subtotal} currency={inv.currency} />
        </dd>
      </div>
      {hasDiscount && (
        <div className="py-1">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-ink-2">Discount</dt>
            <dd>
              <Discount amount={inv.discount_amount} currency={inv.currency} />
            </dd>
          </div>
          {inv.discount_reason && <p className="mt-0.5 text-xs text-ink-3">{inv.discount_reason}</p>}
        </div>
      )}
      <div className={`${row} border-t border-rule font-semibold`}>
        <dt>Total</dt>
        <dd>
          <MoneyText amount={inv.total} currency={inv.currency} strong />
        </dd>
      </div>
      <div className={row}>
        <dt className="text-ink-2">Paid</dt>
        <dd>
          <MoneyText amount={inv.paid} currency={inv.currency} />
        </dd>
      </div>
      {toCents(inv.refunded) > 0n && (
        <div className={row}>
          <dt className="text-ink-2">Refunded</dt>
          <dd>
            <MoneyText amount={inv.refunded} currency={inv.currency} />
          </dd>
        </div>
      )}
      <div className={`${row} border-t border-rule-strong pt-2`}>
        <dt className="font-semibold">Balance</dt>
        <dd>
          <MoneyText
            amount={inv.balance}
            currency={inv.currency}
            className={toCents(inv.balance) > 0n ? "text-lg font-semibold text-alert" : "text-lg font-semibold"}
          />
        </dd>
      </div>
    </dl>
  );
}

function Discount({ amount, currency }: { amount: string; currency: string }) {
  return (
    <span className="whitespace-nowrap tabular">
      <span aria-hidden>−</span>
      <span className="sr-only">minus </span>
      <MoneyText amount={amount} currency={currency} />
    </span>
  );
}

function PaymentsTable({ inv, onRefund }: { inv: BillingInvoice; onRefund?: (p: Payment) => void }) {
  const payments = inv.payments ?? [];
  if (payments.length === 0) {
    return <p className="text-sm text-ink-2">No payments yet.</p>;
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
              <span className="sr-only">Actions</span>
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
          <Link href={`/billing/payments/${p.id}`} className="hover:underline">
            <Ident>{p.receipt_number}</Ident>
          </Link>
        </TD>
        <TD>
          <DateTimeText iso={p.received_at} />
        </TD>
        <TD>{paymentMethodLabel[p.method]}</TD>
        <TD>{p.reference ? <Ident>{p.reference}</Ident> : <span className="text-ink-3">–</span>}</TD>
        <TD>{personName(p.received_by)}</TD>
        <TD align="right">
          <MoneyText amount={p.amount} currency={currency} />
        </TD>
        <TD align="right">
          {toCents(p.refunded) > 0n ? <MoneyText amount={p.refunded} currency={currency} /> : <span className="text-ink-3">–</span>}
        </TD>
        {onRefund && (
          <TD align="right" className="py-1.5">
            {toCents(p.refundable) > 0n && (
              <Button size="sm" onClick={() => onRefund(p)}>
                Refund<span className="sr-only"> {p.receipt_number}</span>
              </Button>
            )}
          </TD>
        )}
      </TR>
      {(p.refunds ?? []).map((r) => (
        <TR key={r.id} className="text-ink-2">
          <TD className="pl-4">
            <span className="text-xs text-ink-3">Refund </span>
            <Ident>{r.refund_number}</Ident>
            <span className="mt-0.5 block max-w-[32ch] text-xs">{r.reason}</span>
          </TD>
          <TD>
            <DateTimeText iso={r.refunded_at} />
          </TD>
          <TD>{paymentMethodLabel[r.method]}</TD>
          <TD>
            <span className="text-ink-3">–</span>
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

function PrintableInvoice({ inv }: { inv: BillingInvoice }) {
  const hasDiscount = toCents(inv.discount_amount) > 0n;
  const payments = inv.payments ?? [];
  return (
    <div className="mx-auto w-full max-w-[190mm] text-[10pt] leading-snug text-black">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-black pb-2">
        <div>
          <p className="text-[13pt] font-semibold">{config.hospitalName}</p>
          <p>Invoice</p>
        </div>
        <div className="text-right">
          <p className="text-[12pt] font-semibold">
            <Ident>{inv.number}</Ident>
          </p>
          <p className="tabular">{formatDateTime(inv.issued_at)}</p>
          <p className="font-semibold">{invoiceStatusLabel[inv.status]}</p>
        </div>
      </div>

      <div className="py-2">
        <p>
          <span className="font-semibold">{inv.patient.full_name}</span> <Ident>{inv.patient.patient_number}</Ident>
        </p>
        {inv.status === "void" && inv.void_reason && <p>Void: {inv.void_reason}</p>}
      </div>

      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b border-black text-left">
            <th className="py-1 pr-2 font-semibold">Item</th>
            <th className="py-1 pl-2 text-right font-semibold">Unit price</th>
            <th className="py-1 pl-2 text-right font-semibold">Qty</th>
            <th className="py-1 pl-2 text-right font-semibold">Amount</th>
          </tr>
        </thead>
        <tbody>
          {inv.items.map((l) => (
            <tr key={l.id} className="border-b border-[#bbb] align-top">
              <td className="py-1 pr-2">
                {l.description}
                {l.code && (
                  <>
                    {" "}
                    <Ident>{l.code}</Ident>
                  </>
                )}
              </td>
              <td className="py-1 pl-2 text-right">
                <MoneyText amount={l.unit_price} currency={inv.currency} />
              </td>
              <td className="py-1 pl-2 text-right tabular">{l.quantity}</td>
              <td className="py-1 pl-2 text-right">
                <MoneyText amount={l.amount} currency={inv.currency} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="ml-auto mt-2 w-full max-w-[80mm]">
        <PrintRow label="Subtotal">
          <MoneyText amount={inv.subtotal} currency={inv.currency} />
        </PrintRow>
        {hasDiscount && (
          <PrintRow label={inv.discount_reason ? `Discount (${inv.discount_reason})` : "Discount"}>
            <Discount amount={inv.discount_amount} currency={inv.currency} />
          </PrintRow>
        )}
        <div className="border-t border-black">
          <PrintRow label="Total" strong>
            <MoneyText amount={inv.total} currency={inv.currency} />
          </PrintRow>
        </div>
        <PrintRow label="Paid">
          <MoneyText amount={inv.paid} currency={inv.currency} />
        </PrintRow>
        {toCents(inv.refunded) > 0n && (
          <PrintRow label="Refunded">
            <MoneyText amount={inv.refunded} currency={inv.currency} />
          </PrintRow>
        )}
        <div className="border-t border-black">
          <PrintRow label="Balance" strong>
            <MoneyText amount={inv.balance} currency={inv.currency} />
          </PrintRow>
        </div>
      </div>

      {payments.length > 0 && (
        <div className="mt-4">
          <p className="font-semibold">Payments</p>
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
        </div>
      )}

      <p className="mt-6 border-t border-[#bbb] pt-1 text-[8pt]">
        Issued by {inv.issued_by?.full_name || "the billing desk"}. Printed {formatDateTime(new Date().toISOString())}.
      </p>
    </div>
  );
}
