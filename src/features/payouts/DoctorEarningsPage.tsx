"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  DateTimeText,
  EmptyState,
  ErrorNotice,
  Ident,
  LoadingBlock,
  MoneyText,
  PageHeader,
  Pagination,
  Person,
  Section,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { useOffset } from "@/lib/hooks";
import { paymentMethodLabel } from "@/lib/labels";
import { toCents } from "@/lib/money";
import { PAYOUTS_PAGE, useEarnings, usePayouts } from "./api";
import { PayDoctorDialog, PayoutDialog } from "./PayoutDialogs";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";

/** One doctor's earnings and payouts, for the people who pay them (`payouts:read`). */
export function DoctorEarningsPage() {
  const { doctorId } = useParams<{ doctorId: string }>();
  return (
    <Guard all={["payouts:read"]} orDoctor={doctorId}>
      <Earnings doctorId={doctorId} />
    </Guard>
  );
}

/** The same for the signed-in doctor, without `payouts:read` (guide 3.9, "My earnings"). */
export function MyEarningsPage() {
  const { doctorId } = useAuth();
  return <Guard doctor>{doctorId && <Earnings doctorId={doctorId} mine />}</Guard>;
}

function Earnings({ doctorId, mine }: { doctorId: string; mine?: boolean }) {
  const { can, staff } = useAuth();
  const { data, error, refetch } = useEarnings(doctorId);
  const [paying, setPaying] = useState(false);
  const [opened, setOpened] = useState<string | null>(null);
  // Nobody pays themselves, whatever their permissions, so the button isn't there.
  const canPay = can("payouts:manage") && staff?.id !== doctorId;
  const back = mine ? undefined : { href: "/billing/payouts", label: "Doctor payouts" };

  if (error && !data)
    return (
      <>
        <PageHeader title={mine ? "My earnings" : "Doctor payouts"} back={back} />
        <ErrorNotice error={error} onRetry={() => refetch()} />
      </>
    );
  if (!data) return <LoadingBlock label="Loading the earnings" />;

  return (
    <>
      <PageHeader
        title={mine ? "My earnings" : data.doctor.full_name}
        back={back}
        meta={mine ? undefined : <Ident>{data.doctor.employee_number}</Ident>}
        description={mine ? "Your share of the fees patients have paid, and what the hospital has paid you." : undefined}
        actions={
          canPay && (
            <Button
              variant="primary"
              onClick={() => setPaying(true)}
              disabledReason={toCents(data.total) > 0n ? null : "Nothing is owed to this doctor yet."}
            >
              Pay out
            </Button>
          )
        }
      />
      <Stack spacing={2.5}>
        {error && <ErrorNotice compact error={error} onRetry={() => refetch()} />}
        <Section title="Ready to pay out">
          <Box sx={{ display: "flex", flexWrap: "wrap", columnGap: 6, rowGap: 1.5, mb: data.lines.length ? 2 : 0 }}>
            <MoneyText amount={data.total} strong sx={{ typography: "h1" }} />
            <Box sx={{ typography: "body2", color: "text.secondary", alignSelf: "center" }}>
              <MoneyText amount={data.awaiting_payment} strong sx={{ color: "text.primary" }} /> more is waiting for bills to be paid. It
              can&apos;t be paid out yet.
            </Box>
          </Box>
          {data.lines.length > 0 && (
            <Table label="Shares ready to pay out">
              <THead>
                <tr>
                  <TH>Invoice</TH>
                  <TH>Issued</TH>
                  <TH>Patient</TH>
                  <TH>For</TH>
                  <TH align="right">Billed</TH>
                  <TH align="right">Share</TH>
                </tr>
              </THead>
              <TBody>
                {data.lines.map((l) => (
                  <TR key={l.invoice_item_id}>
                    <TD>
                      <Ident>{l.invoice_number}</Ident>
                    </TD>
                    <TD>
                      <DateTimeText iso={l.issued_at} />
                    </TD>
                    <TD>
                      <Ident>{l.patient_number}</Ident>
                    </TD>
                    <TD>{l.description}</TD>
                    <TD align="right">
                      <MoneyText amount={l.amount} />
                    </TD>
                    <TD align="right">
                      <MoneyText amount={l.share} strong />
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Section>
        <History doctorId={doctorId} onOpen={setOpened} />
      </Stack>
      {/* The live figures: a refused payout reloads them, and the dialog must show what it would pay. */}
      {paying && <PayDoctorDialog earnings={data} onClose={() => setPaying(false)} />}
      {opened && <PayoutDialog payoutId={opened} onClose={() => setOpened(null)} />}
    </>
  );
}

function History({ doctorId, onOpen }: { doctorId: string; onOpen: (id: string) => void }) {
  const [offset, setOffset] = useOffset();
  const { data, error, refetch } = usePayouts(doctorId, offset);
  return (
    <Section title="Paid out">
      {error && !data ? (
        <ErrorNotice error={error} onRetry={() => refetch()} compact />
      ) : !data ? (
        <LoadingBlock label="Loading the payouts" />
      ) : data.total === 0 ? (
        <EmptyState title="Nothing paid out yet" sx={{ py: 3 }} />
      ) : (
        <>
          <Table label="Payouts">
            <THead>
              <tr>
                <TH>Payout</TH>
                <TH>Paid</TH>
                <TH>Method</TH>
                <TH>By</TH>
                <TH align="right">Amount</TH>
              </tr>
            </THead>
            <TBody>
              {data.items.map((p) => (
                <TR key={p.id}>
                  <TD>
                    <Button variant="ghost" size="sm" onClick={() => onOpen(p.id)} aria-label={`Open payout ${p.number}`} sx={{ ml: -1 }}>
                      <Ident>{p.number}</Ident>
                    </Button>
                  </TD>
                  <TD>
                    <DateTimeText iso={p.paid_at} />
                  </TD>
                  <TD>
                    {paymentMethodLabel[p.method]}
                    {p.reference && <Box sx={{ typography: "caption", color: "text.secondary" }}>{p.reference}</Box>}
                  </TD>
                  <TD>
                    <Person person={p.paid_by} />
                  </TD>
                  <TD align="right">
                    <MoneyText amount={p.amount} strong />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pagination offset={offset} limit={PAYOUTS_PAGE} total={data.total} onChange={setOffset} noun="payouts" />
        </>
      )}
    </Section>
  );
}
