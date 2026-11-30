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
import Box from "@mui/material/Box";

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
        {rows.map((inv) => {
          const open = inv.status !== "void" && toCents(inv.balance) > 0n;
          return (
            <TR
              key={inv.id}
              muted={inv.status === "void"}
              onClick={() => router.push(`/billing/invoices/${inv.id}`)}
              sx={dense ? { "& > td": { py: 1 } } : undefined}
            >
              <TD>
                <Box
                  component={Link}
                  href={`/billing/invoices/${inv.id}`}
                  sx={{ "&:hover": { textDecoration: "underline" } }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <Ident>{inv.number}</Ident>
                </Box>
                {isPharmacyInvoice(inv) && (
                  <Box component="span" sx={{ ml: 1, fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
                    Pharmacy
                  </Box>
                )}
              </TD>
              {showPatient && (
                <TD>
                  <Box component="span" sx={{ fontWeight: 500 }}>
                    {inv.patient.full_name}
                  </Box>
                  <Box component="span" sx={{ ml: 1, color: "text.muted" }}>
                    <Ident>{inv.patient.patient_number}</Ident>
                  </Box>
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
                <TD align="right" sx={{ py: 0.75 }}>
                  {open && (
                    <Button
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        onPay(inv);
                      }}
                    >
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
