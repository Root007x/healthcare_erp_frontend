"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Invoice } from "@/api/types";
import {
  Button,
  DateTimeText,
  Ident,
  InvoiceStatusMark,
  MoneyText,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { toCents } from "@/lib/money";
import { isPharmacyInvoice } from "./api";

export function InvoiceTable({
  rows,
  showPatient = true,
  dense,
  onPay,
  label = "Invoices",
}: {
  rows: Invoice[];
  showPatient?: boolean;
  dense?: boolean;
  /** A "Take payment" row action on invoices with something still owed. */
  onPay?: (invoice: Invoice) => void;
  /** Names the table's scroll region. */
  label?: string;
}) {
  const router = useRouter();
  return (
    <Table label={label}>
      <THead>
        <tr>
          <TH>Number</TH>
          {showPatient && <TH>Patient</TH>}
          <TH>Issued</TH>
          <TH align="right">Total</TH>
          <TH align="right">Balance</TH>
          <TH>Status</TH>
          {onPay && (
            <TH>
              <span className="sr-only">Actions</span>
            </TH>
          )}
        </tr>
      </THead>
      <TBody>
        {rows.map((inv) => {
          const open = inv.status !== "void" && toCents(inv.balance) > 0n;
          return (
            <TR
              key={inv.id}
              muted={inv.status === "void"}
              onClick={() => router.push(`/billing/invoices/${inv.id}`)}
              className={dense ? "[&>td]:py-2" : undefined}
            >
              <TD>
                <Link href={`/billing/invoices/${inv.id}`} className="hover:underline" onClick={(e) => e.stopPropagation()}>
                  <Ident>{inv.number}</Ident>
                </Link>
                {isPharmacyInvoice(inv) && <span className="ml-2 text-xs text-ink-3">Pharmacy</span>}
              </TD>
              {showPatient && (
                <TD>
                  <span className="font-semibold">{inv.patient.full_name}</span>
                  <span className="ml-2 text-ink-3">
                    <Ident>{inv.patient.patient_number}</Ident>
                  </span>
                </TD>
              )}
              <TD>
                <DateTimeText iso={inv.issued_at} />
              </TD>
              <TD align="right">
                <MoneyText amount={inv.total} currency={inv.currency} />
              </TD>
              <TD align="right">
                <MoneyText amount={inv.balance} currency={inv.currency} strong={toCents(inv.balance) > 0n} />
              </TD>
              <TD>
                <InvoiceStatusMark status={inv.status} />
              </TD>
              {onPay && (
                <TD align="right" className="py-1.5">
                  {open && (
                    <Button
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        onPay(inv);
                      }}
                    >
                      Take payment<span className="sr-only"> on {inv.number}</span>
                    </Button>
                  )}
                </TD>
              )}
            </TR>
          );
        })}
      </TBody>
    </Table>
  );
}
