"use client";

import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { AdmissionAccount } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { LostWriteNotice } from "@/components/orders/LostWriteNotice";
import { PdfButton } from "@/components/print/PdfButton";
import {
  Button,
  ConfirmDialog,
  DateTimeText,
  ErrorNotice,
  Ident,
  LoadingBlock,
  MoneyText,
  Person,
  Section,
  StatusMark,
  Table,
  TBody,
  TD,
  TextLink,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { paymentMethodLabel } from "@/lib/labels";
import { formatMoney, fromCents, toCents } from "@/lib/money";
import { invalidateStayMoney, useStayAccount } from "./api";
import { DepositDialog, freeDeposit } from "./DepositDialog";
import Box from "@mui/material/Box";

/**
 * The stay's money (guide 3.15, `billing:read`): what is billed and owed, the deposits,
 * and the bed days so far. The desk takes deposits while the patient is in, pays the
 * bills from them (settling), and gives back what is left after discharge.
 */
export function AccountTab({ admissionId }: { admissionId: string }) {
  const { data, error, refetch } = useStayAccount(admissionId);
  if (error && !data) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!data) return <LoadingBlock label="Loading the account" />;
  return (
    <>
      {error && <ErrorNotice compact error={error} onRetry={() => refetch()} sx={{ mb: 2 }} />}
      <Account account={data} />
    </>
  );
}

function Account({ account: a }: { account: AdmissionAccount }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<"take" | "refund" | "settle" | null>(null);
  const [lost, setLost] = useState(false);
  const stay = a.admission;
  const inHospital = stay.status === "admitted";
  const due = toCents(a.due);
  const held = toCents(a.deposit_balance);
  const usable = fromCents(held < due ? held : due);
  const free = freeDeposit(a);
  const close = () => setDialog(null);

  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
      {lost && <LostWriteNotice what="the bills were paid from the deposit" onDismiss={() => setLost(false)} />}
      <Section
        title="Account"
        description={inHospital ? "Bed days are billed at discharge; until then they are an estimate." : undefined}
        actions={
          <>
            {can("billing:collect") && inHospital && <Button onClick={() => setDialog("take")}>Take a deposit</Button>}
            {can("billing:collect") && held > 0n && due > 0n && (
              <Button variant={inHospital ? "secondary" : "primary"} onClick={() => setDialog("settle")}>
                Pay bills from deposit
              </Button>
            )}
            {can("billing:refund") && !inHospital && toCents(free) > 0n && (
              <Button variant={due > 0n ? "secondary" : "primary"} onClick={() => setDialog("refund")}>
                Refund deposit
              </Button>
            )}
            <PdfButton path={`/admissions/${stay.id}/account/pdf`} filename={`${stay.number}-bill.pdf`}>
              {inHospital ? "Print interim bill" : "Print bill"}
            </PdfButton>
          </>
        }
      >
        <Position account={a} />
        <Box
          component="dl"
          sx={{ m: 0, mt: 2.5, display: "grid", columnGap: 5, gridTemplateColumns: { md: "repeat(2, minmax(0, 1fr))" }, alignItems: "start" }}
        >
          <div>
            <Line label="Billed" amount={a.billed} />
            {toCents(a.covered) > 0n && <Line label="Billed to insurers or companies" amount={a.covered} minus />}
            {toCents(a.credited) > 0n && <Line label="Credit notes" amount={a.credited} minus />}
            <Line label="Still due on the bills" amount={a.due} strong />
            {a.bed_charges_so_far !== null && <Line label="Bed days so far (estimate)" amount={a.bed_charges_so_far} />}
          </div>
          <div>
            <Line label="Deposits taken" amount={a.deposited} />
            <Line label="Used on bills" amount={a.deposit_used} minus />
            {toCents(a.deposit_refunded) > 0n && <Line label="Given back" amount={a.deposit_refunded} minus />}
            <Line label="Deposit held" amount={a.deposit_balance} strong />
          </div>
        </Box>
      </Section>

      <Section title="Bills" description="Every invoice issued during the stay.">
        {a.invoices.length === 0 ? (
          <Empty>Nothing billed yet.</Empty>
        ) : (
          <Table label="Invoices of this stay">
            <THead>
              <tr>
                <TH>Invoice</TH>
                <TH>Issued</TH>
                <TH align="right">Total</TH>
                <TH align="right">Still due</TH>
              </tr>
            </THead>
            <TBody>
              {a.invoices.map((i) => (
                <TR key={i.id} muted={i.is_void}>
                  <TD>
                    <TextLink href={`/billing/invoices/${i.id}`}>{i.number}</TextLink>
                    {i.is_void && (
                      <Box component="span" sx={{ ml: 1 }}>
                        <StatusMark tone="muted">Void</StatusMark>
                      </Box>
                    )}
                  </TD>
                  <TD>
                    <DateTimeText iso={i.issued_at} />
                  </TD>
                  <TD align="right">
                    <MoneyText amount={i.total} />
                  </TD>
                  <TD align="right">{i.is_void ? "" : <MoneyText amount={i.balance} strong={toCents(i.balance) > 0n} />}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Section>

      <Section title="Deposits">
        {a.deposits.length === 0 ? (
          <Empty>No deposit taken.</Empty>
        ) : (
          <Table label="Deposits of this stay">
            <THead>
              <tr>
                <TH>Number</TH>
                <TH>When</TH>
                <TH>Method</TH>
                <TH>By</TH>
                <TH align="right">Amount</TH>
              </tr>
            </THead>
            <TBody>
              {a.deposits.map((d) => (
                <TR key={d.id}>
                  <TD>
                    <Ident>{d.number}</Ident>
                  </TD>
                  <TD>
                    <DateTimeText iso={d.received_at} />
                  </TD>
                  <TD>
                    {paymentMethodLabel[d.method]}
                    {d.reference && <Box sx={{ typography: "caption", color: "text.secondary" }}>{d.reference}</Box>}
                  </TD>
                  <TD>
                    <Person person={d.received_by} />
                  </TD>
                  <TD align="right">
                    <MoneyText amount={d.amount} />
                  </TD>
                </TR>
              ))}
              {a.deposit_refunds.map((r) => (
                <TR key={r.id}>
                  <TD>
                    <Ident>{r.number}</Ident>
                    <Box sx={{ typography: "caption", color: "text.secondary" }}>Given back</Box>
                  </TD>
                  <TD>
                    <DateTimeText iso={r.refunded_at} />
                  </TD>
                  <TD>
                    {paymentMethodLabel[r.method]}
                    <Box sx={{ typography: "caption", color: "text.secondary" }}>{r.reason}</Box>
                  </TD>
                  <TD>
                    <Person person={r.refunded_by} />
                  </TD>
                  <TD align="right">
                    <span aria-hidden>−</span>
                    <MoneyText amount={r.amount} />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Section>

      {(dialog === "take" || dialog === "refund") && <DepositDialog kind={dialog} account={a} onClose={close} />}
      <ConfirmDialog
        open={dialog === "settle"}
        onOpenChange={(o) => !o && close()}
        title="Pay the bills from the deposit?"
        consequence={
          <>
            <MoneyText amount={usable} strong /> of the <MoneyText amount={a.deposit_balance} /> held pays the open bills, oldest first.
            {held < due && (
              <>
                {" "}
                <MoneyText amount={fromCents(due - held)} strong /> stays due: take it as a payment on the bill.
              </>
            )}
          </>
        }
        confirmLabel="Pay from deposit"
        onConfirm={async () => {
          try {
            const after = await api.post<AdmissionAccount>(`/admissions/${stay.id}/settle`);
            toast.success("Bills paid from the deposit", { description: `${formatMoney(after.deposit_balance)} of the deposit left.` });
          } catch (err) {
            // Settling again after a lost answer only finds nothing left to pay, but say so.
            if (!isApiError(err) || !err.networkError) {
              void invalidateStayMoney(qc, stay.patient.id);
              throw err;
            }
            setLost(true);
          }
          void invalidateStayMoney(qc, stay.patient.id);
        }}
      />
    </Box>
  );
}

/** The bottom line, in the words of the printed bill. */
function Position({ account: a }: { account: AdmissionAccount }) {
  const n = toCents(a.position);
  const inHospital = a.admission.status === "admitted";
  const label =
    n < 0n
      ? inHospital
        ? "Ask for a top-up of"
        : "To pay"
      : n > 0n
        ? inHospital
          ? "Deposit left after bills and bed days so far"
          : "To return to the patient"
        : "Settled: nothing to pay or return";
  return (
    <div>
      <Box sx={{ typography: "body2", color: "text.secondary" }}>{label}</Box>
      {n !== 0n && <MoneyText amount={fromCents(n < 0n ? -n : n)} owed={n < 0n} strong sx={{ typography: "h1" }} />}
    </div>
  );
}

function Line({ label, amount, minus, strong }: { label: string; amount: string; minus?: boolean; strong?: boolean }) {
  return (
    <Box sx={{ display: "flex", justifyContent: "space-between", gap: 2, py: 0.75, borderBottom: 1, borderColor: "divider" }}>
      <Box component="dt" sx={{ color: "text.secondary", ...(strong && { color: "text.primary", fontWeight: 500 }) }}>
        {label}
      </Box>
      <Box component="dd" sx={{ m: 0 }}>
        {minus && toCents(amount) > 0n && "−"}
        <MoneyText amount={amount} strong={strong} />
      </Box>
    </Box>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <Box sx={{ typography: "body2", color: "text.secondary" }}>{children}</Box>;
}
