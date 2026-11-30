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
import Box from "@mui/material/Box";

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

  return (
    <div>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", columnGap: 1.5, rowGap: 0.5 }}>
        <Box component="span" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
          Balance due
        </Box>
        <MoneyText
          amount={data.outstanding}
          currency={data.currency}
          sx={{ fontSize: "1.35rem", lineHeight: "1.8rem", fontWeight: 500 }}
        />
        <Box component="span" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
          {data.open_invoices.length === 0
            ? "Nothing owed"
            : `on ${data.open_invoices.length} open invoice${data.open_invoices.length === 1 ? "" : "s"}`}
        </Box>
      </Box>

      {data.open_invoices.length > 0 && (
        <Box sx={{ mt: 1.5 }}>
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
              {data.open_invoices.map((inv) => (
                <TR key={inv.id}>
                  <TD>
                    <Box
                      component={Link}
                      href={`/billing/invoices/${inv.id}`}
                      sx={{ "&:hover": { textDecoration: "underline" } }}
                    >
                      <Ident>{inv.number}</Ident>
                    </Box>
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
                    <TD align="right" sx={{ py: 0.75 }}>
                      <Button size="sm" onClick={() => setPaying(inv.id)}>
                        Take payment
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
                          on {inv.number}
                        </Box>
                      </Button>
                    </TD>
                  )}
                </TR>
              ))}
            </TBody>
          </Table>
        </Box>
      )}

      <TakePaymentDialog invoiceId={paying} onClose={() => setPaying(null)} />
    </div>
  );
}
