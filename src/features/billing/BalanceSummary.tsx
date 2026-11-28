"use client";

import Link from "next/link";
import { useState } from "react";
import type { InvoiceStatus, Money } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  DateTimeText,
  ErrorNotice,
  Ident,
  InvoiceStatusMark,
  LoadingBlock,
  MoneyText,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { toCents } from "@/lib/money";
import { usePatientBalance } from "./api";
import { TakePaymentDialog } from "./TakePaymentDialog";

function openStatus(total: Money, balance: Money): InvoiceStatus {
  return toCents(balance) < toCents(total) ? "partially_paid" : "unpaid";
}

/** What the patient owes, with each open invoice ready to be paid (guide 3.9). */
export function BalanceSummary({ patientId }: { patientId: string }) {
  const { can } = useAuth();
  const { data, error, refetch } = usePatientBalance(patientId);
  const [paying, setPaying] = useState<string | null>(null);

  if (error) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!data) return <LoadingBlock label="Loading the balance" />;

  const owes = toCents(data.outstanding) > 0n;
  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-sm text-ink-2">Outstanding</span>
        <MoneyText
          amount={data.outstanding}
          currency={data.currency}
          className={owes ? "text-xl font-semibold text-alert" : "text-xl font-semibold"}
        />
        <span className="text-sm text-ink-3">
          {data.open_invoices.length === 0
            ? "Nothing owed"
            : `on ${data.open_invoices.length} open invoice${data.open_invoices.length === 1 ? "" : "s"}`}
        </span>
      </div>

      {data.open_invoices.length > 0 && (
        <div className="mt-3">
          <Table label="Open invoices">
            <THead>
              <tr>
                <TH>Invoice</TH>
                <TH>Issued</TH>
                <TH align="right">Total</TH>
                <TH align="right">Balance</TH>
                <TH>Status</TH>
                {can("billing:collect") && (
                  <TH>
                    <span className="sr-only">Actions</span>
                  </TH>
                )}
              </tr>
            </THead>
            <TBody>
              {data.open_invoices.map((inv) => (
                <TR key={inv.id}>
                  <TD>
                    <Link href={`/billing/invoices/${inv.id}`} className="hover:underline">
                      <Ident>{inv.number}</Ident>
                    </Link>
                  </TD>
                  <TD>
                    <DateTimeText iso={inv.issued_at} />
                  </TD>
                  <TD align="right">
                    <MoneyText amount={inv.total} currency={data.currency} />
                  </TD>
                  <TD align="right">
                    <MoneyText amount={inv.balance} currency={data.currency} strong />
                  </TD>
                  <TD>
                    <InvoiceStatusMark status={openStatus(inv.total, inv.balance)} />
                  </TD>
                  {can("billing:collect") && (
                    <TD align="right" className="py-1.5">
                      <Button size="sm" onClick={() => setPaying(inv.id)}>
                        Take payment<span className="sr-only"> on {inv.number}</span>
                      </Button>
                    </TD>
                  )}
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
      )}

      <TakePaymentDialog invoiceId={paying} onClose={() => setPaying(null)} />
    </div>
  );
}
