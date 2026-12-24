"use client";

import Link from "next/link";
import { useState } from "react";
import type { InvoiceStatus, OpenInvoice } from "@/api/types";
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

/** Partly paid only when money came in: returns, credit notes and insurers also lower the balance (guide 7.5). */
function openStatus(inv: OpenInvoice): InvoiceStatus {
  const billed = toCents(inv.total) - toCents(inv.returned) - toCents(inv.credited) - toCents(inv.covered);
  return toCents(inv.balance) < billed ? "partially_paid" : "unpaid";
}

const LESS = [
  ["returned", "returned"],
  ["credited", "credited"],
  ["covered", "billed to insurer"],
] as const;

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
        <Box component="span" sx={{ typography: "body2", color: "text.secondary" }}>
          Balance due
        </Box>
        <MoneyText amount={data.outstanding} currency={data.currency} owed sx={{ typography: "subtitle1" }} />
        <Box component="span" sx={{ typography: "body2", color: "text.muted" }}>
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
                    {LESS.filter(([k]) => toCents(inv[k]) > 0n).map(([k, label]) => (
                      <Box key={k} component="span" sx={{ display: "block", typography: "caption", color: "text.secondary" }}>
                        less <MoneyText amount={inv[k]} currency={data.currency} /> {label}
                      </Box>
                    ))}
                  </TD>
                  <TD align="right">
                    <MoneyText amount={inv.balance} currency={data.currency} strong />
                  </TD>
                  <TD>
                    <InvoiceStatusMark status={openStatus(inv)} />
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
