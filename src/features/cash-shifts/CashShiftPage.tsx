"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import type { CashShift, CashShiftDetail, Money } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  DateTimeText,
  EmptyState,
  ErrorNotice,
  Ident,
  KeyValues,
  LoadingBlock,
  MoneyText,
  PageHeader,
  Person,
  Section,
  StatusMark,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { PrintRow, PrintSheet, printNow } from "@/features/billing/print";
import { formatDateTime } from "@/lib/time";
import { useCashShift } from "./api";
import { CloseShiftDialog, Difference } from "./ShiftDialogs";
import Box from "@mui/material/Box";
import PrintRounded from "@mui/icons-material/PrintRounded";

export function CashShiftPage() {
  return (
    <Guard any={["billing:collect", "billing:refund", "cash_shifts:manage"]}>
      <ShiftDetail />
    </Guard>
  );
}

/** One kind of cash line: what the shift took in or paid out, oldest first. */
interface LineGroup {
  title: string;
  direction: "in" | "out";
  rows: { number: string; about: string; amount: Money; at: string }[];
  /** What the second column says (invoice, admission, doctor, supplier). */
  aboutLabel: string;
}

function groupsOf(s: CashShiftDetail): LineGroup[] {
  return [
    { title: "Cash payments", direction: "in" as const, aboutLabel: "Invoice", rows: s.payments.map((l) => ({ ...l, about: l.invoice_number })) },
    { title: "Cash deposits", direction: "in" as const, aboutLabel: "Admission", rows: s.deposits.map((l) => ({ ...l, about: l.admission_number })) },
    { title: "Supplier payments reversed", direction: "in" as const, aboutLabel: "Supplier", rows: s.supplier_reversals.map((l) => ({ ...l, about: l.supplier_name })) },
    { title: "Cash refunds", direction: "out" as const, aboutLabel: "Invoice", rows: s.refunds.map((l) => ({ ...l, about: l.invoice_number })) },
    { title: "Deposits given back", direction: "out" as const, aboutLabel: "Admission", rows: s.deposit_refunds.map((l) => ({ ...l, about: l.admission_number })) },
    { title: "Doctor payouts", direction: "out" as const, aboutLabel: "Doctor", rows: s.doctor_payouts.map((l) => ({ ...l, about: l.doctor_name })) },
    { title: "Supplier payments", direction: "out" as const, aboutLabel: "Supplier", rows: s.supplier_payments.map((l) => ({ ...l, about: l.supplier_name })) },
  ].filter((g) => g.rows.length > 0 || g.title === "Cash payments" || g.title === "Cash refunds");
}

function ShiftDetail() {
  const { shiftId } = useParams<{ shiftId: string }>();
  const { user, can } = useAuth();
  const { data: shift, error, refetch } = useCashShift(shiftId);
  const [closing, setClosing] = useState<CashShift | null>(null);

  if (error) {
    return (
      <>
        <PageHeader title="Cash shift" back={{ href: "/billing", label: "Billing desk" }} />
        <ErrorNotice error={error} onRetry={() => refetch()} />
      </>
    );
  }
  if (!shift) return <LoadingBlock label="Loading the cash shift" />;

  const own = shift.cashier.id === user?.id;
  const canClose = shift.is_open && (own || can("cash_shifts:manage"));
  const groups = groupsOf(shift);

  return (
    <>
      <PrintSheet>
        <CloseOutSheet shift={shift} groups={groups} />
      </PrintSheet>
      <PageHeader
        title={
          <>
            Cash shift <Ident>{shift.number}</Ident>
          </>
        }
        back={can("cash_shifts:manage") ? { href: "/billing/shifts", label: "Cash shifts" } : { href: "/billing", label: "Billing desk" }}
        meta={shift.is_open ? <StatusMark tone="calm">Open</StatusMark> : <StatusMark tone="muted">Closed</StatusMark>}
        description={
          <>
            <Person person={shift.cashier} />, opened <DateTimeText iso={shift.opened_at} />
          </>
        }
        actions={
          <>
            <Button icon={<PrintRounded sx={{ fontSize: 16 }} />} onClick={printNow}>
              Print close-out sheet
            </Button>
            {canClose && (
              <Button variant="primary" onClick={() => setClosing(shift)}>
                {own ? "Close shift" : "Close their shift"}
              </Button>
            )}
          </>
        }
      />

      <Section title="The drawer" sx={{ mb: 3 }}>
        <KeyValues
          columns={3}
          items={[
            { label: "Opening float", value: <MoneyText amount={shift.opening_float} /> },
            { label: "Cash in", value: <MoneyText amount={shift.cash_in} /> },
            { label: "Cash out", value: <MoneyText amount={shift.cash_out} /> },
            {
              label: shift.is_open ? "Should hold now" : "Should have held",
              value: <MoneyText amount={shift.expected} strong />,
            },
            ...(shift.is_open
              ? []
              : [
                  { label: "Counted", value: <MoneyText amount={shift.counted} strong /> },
                  { label: "Difference", value: <Difference amount={shift.difference} /> },
                  {
                    label: "Closed",
                    value: (
                      <>
                        <DateTimeText iso={shift.closed_at} /> by <Person person={shift.closed_by} />
                      </>
                    ),
                  },
                  { label: "Why the count was off", value: shift.reason, wide: true },
                ]),
          ]}
        />
      </Section>

      {groups.map((g) => (
        <Section key={g.title} title={g.title} sx={{ mb: 3 }}>
          {g.rows.length === 0 ? (
            <EmptyState title={`No ${g.title.toLowerCase()} in this shift`} sx={{ py: 3 }} />
          ) : (
            <Table label={g.title}>
              <THead>
                <tr>
                  <TH>Number</TH>
                  <TH>{g.aboutLabel}</TH>
                  <TH>Time</TH>
                  <TH align="right">Amount</TH>
                </tr>
              </THead>
              <TBody>
                {g.rows.map((r) => (
                  <TR key={r.number}>
                    <TD>
                      <Ident>{r.number}</Ident>
                    </TD>
                    <TD>{g.aboutLabel === "Invoice" || g.aboutLabel === "Admission" ? <Ident>{r.about}</Ident> : r.about}</TD>
                    <TD>
                      <DateTimeText iso={r.at} />
                    </TD>
                    <TD align="right">
                      <MoneyText amount={r.amount} />
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Section>
      ))}

      <CloseShiftDialog shift={closing} onClose={() => setClosing(null)} onClosed={() => void refetch()} />
    </>
  );
}

/** The paper version: figures, every line, and lines to sign (guide 3.9's close-out sheet). */
function CloseOutSheet({ shift, groups }: { shift: CashShiftDetail; groups: LineGroup[] }) {
  return (
    <Box sx={{ fontSize: "10pt", lineHeight: 1.4, color: "#000", maxWidth: "180mm", mx: "auto" }}>
      <Box component="h1" sx={{ fontSize: "14pt", m: 0, mb: 0.5 }}>
        Cash shift {shift.number}
      </Box>
      <Box component="p" sx={{ m: 0, mb: 2 }}>
        {shift.cashier.full_name || shift.cashier.email} · opened {formatDateTime(shift.opened_at)}
        {shift.closed_at ? ` · closed ${formatDateTime(shift.closed_at)}` : " · still open"}
      </Box>
      <Box sx={{ maxWidth: "90mm", mb: 2 }}>
        <PrintRow label="Opening float">
          <MoneyText amount={shift.opening_float} />
        </PrintRow>
        <PrintRow label="Cash in">
          <MoneyText amount={shift.cash_in} />
        </PrintRow>
        <PrintRow label="Cash out">
          <MoneyText amount={shift.cash_out} />
        </PrintRow>
        <PrintRow label="Should hold" strong>
          <MoneyText amount={shift.expected} />
        </PrintRow>
        {!shift.is_open && (
          <>
            <PrintRow label="Counted" strong>
              <MoneyText amount={shift.counted} />
            </PrintRow>
            <PrintRow label="Difference">
              <MoneyText amount={shift.difference} />
            </PrintRow>
            {shift.reason && <PrintRow label="Reason">{shift.reason}</PrintRow>}
          </>
        )}
      </Box>
      {groups
        .filter((g) => g.rows.length > 0)
        .map((g) => (
          <Box key={g.title} sx={{ mb: 2 }}>
            <Box component="h2" sx={{ fontSize: "11pt", m: 0, mb: 0.5 }}>
              {g.title} ({g.direction === "in" ? "in" : "out"})
            </Box>
            <Box component="table" sx={{ width: "100%", borderCollapse: "collapse", "& td, & th": { py: 0.25, textAlign: "left" } }}>
              <tbody>
                {g.rows.map((r) => (
                  <tr key={r.number}>
                    <td>{r.number}</td>
                    <td>{r.about}</td>
                    <td>{formatDateTime(r.at)}</td>
                    <Box component="td" sx={{ textAlign: "right !important", fontVariantNumeric: "tabular-nums" }}>
                      <MoneyText amount={r.amount} />
                    </Box>
                  </tr>
                ))}
              </tbody>
            </Box>
          </Box>
        ))}
      <Box sx={{ mt: 6, display: "flex", gap: 6 }}>
        {["Cashier", "Checked by"].map((who) => (
          <Box key={who} sx={{ flex: 1, borderTop: "1px solid #000", pt: 0.5 }}>
            {who}
          </Box>
        ))}
      </Box>
    </Box>
  );
}
