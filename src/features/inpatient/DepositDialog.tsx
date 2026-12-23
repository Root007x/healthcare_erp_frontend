"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError, type ApiError } from "@/api/client";
import type { AdmissionAccount, Deposit, DepositRefund } from "@/api/types";
import {
  Button,
  DateTimeText,
  Dialog,
  Field,
  FormError,
  Ident,
  Input,
  MoneyText,
  PatientIdentity,
  Select,
  Textarea,
  fieldAria,
} from "@/components/ui";
import { config } from "@/config";
import { UnconfirmedWrite } from "@/features/billing/UnconfirmedWrite";
import { CashShiftNotice } from "@/features/cash-shifts/MyShift";
import { paymentMethodLabel } from "@/lib/labels";
import { formatMoney, fromCents, normaliseAmount, toCents } from "@/lib/money";
import { PAYMENT_METHODS, positiveAmount, type FormPaymentMethod } from "@/lib/moneyFields";
import { invalidateStayMoney, useStayAccount } from "./api";
import Box from "@mui/material/Box";

/** Deposit not needed for the bills: what can be given back after discharge. */
export function freeDeposit(a: AdmissionAccount): string {
  const free = toCents(a.deposit_balance) - toCents(a.due);
  return fromCents(free > 0n ? free : 0n);
}

/**
 * Take a deposit, or give back what is left of it (guide 3.15). Money is never sent twice
 * blindly: after a lost answer the account is reloaded and what is on record is shown
 * (guide 9.3).
 */
export function DepositDialog({ kind, account: opened, onClose }: { kind: "take" | "refund"; account: AdmissionAccount; onClose: () => void }) {
  const qc = useQueryClient();
  const live = useStayAccount(opened.admission.id);
  const account = live.data ?? opened;
  const stay = account.admission;
  const taking = kind === "take";
  const free = freeDeposit(account);
  const [amount, setAmount] = useState(() =>
    taking ? (toCents(opened.position) < 0n ? fromCents(-toCents(opened.position)) : "") : freeDeposit(opened),
  );
  const [method, setMethod] = useState<FormPaymentMethod>("cash");
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  /** Numbers on record when an unanswered request was sent; null while filling the form. */
  const [known, setKnown] = useState<string[] | null>(null);
  const [checked, setChecked] = useState(false);

  const value = positiveAmount(amount);
  const text = note.trim();
  const problems = {
    amount: !value
      ? "Enter an amount above zero, like 250 or 250.50."
      : !taking && toCents(value) > toCents(free)
        ? `At most ${formatMoney(free)} can be given back.`
        : undefined,
    note: taking
      ? text.length > 100
        ? "Keep it under 100 characters."
        : undefined
      : text.length < 3
        ? "Give a reason of at least 3 characters."
        : text.length > 500
          ? "Keep it under 500 characters."
          : undefined,
  };
  const server: Record<string, string> = isApiError(error)
    ? Object.fromEntries((error as ApiError).fields.filter((f) => f.loc.length === 2).map((f) => [String(f.loc[1]), f.msg.replace(/^Value error, /, "")]))
    : {};
  const amountError = (touched ? problems.amount : undefined) ?? server.amount;
  const noteError = (touched ? problems.note : undefined) ?? server.reference ?? server.reason;

  const recorded: { number: string; amount: string; method: Deposit["method"]; at: string }[] = taking
    ? account.deposits.map((d) => ({ number: d.number, amount: d.amount, method: d.method, at: d.received_at }))
    : account.deposit_refunds.map((d) => ({ number: d.number, amount: d.amount, method: d.method, at: d.refunded_at }));

  const reload = async () => {
    const r = await live.refetch();
    if (r.status === "success") setChecked(true);
  };

  const save = async () => {
    setTouched(true);
    if (problems.amount || problems.note) return;
    setBusy(true);
    setError(null);
    const sent = normaliseAmount(amount)!;
    try {
      if (taking) {
        const d = await api.post<Deposit>(`/admissions/${stay.id}/deposits`, { amount: sent, method, ...(text ? { reference: text } : {}) });
        toast.success(`Deposit ${d.number} taken`, { description: formatMoney(d.amount) });
      } else {
        const d = await api.post<DepositRefund>(`/admissions/${stay.id}/deposit-refunds`, { amount: sent, method, reason: text });
        toast.success(`Deposit refund ${d.number} recorded`, { description: `${formatMoney(d.amount)} goes back to the patient.` });
      }
      void invalidateStayMoney(qc, stay.patient.id);
      onClose();
    } catch (err) {
      setBusy(false);
      if (isApiError(err) && err.networkError) {
        setKnown(recorded.map((r) => r.number));
        setChecked(false);
        void invalidateStayMoney(qc, stay.patient.id);
        void reload();
        return;
      }
      if (isApiError(err) && (err.status === 400 || err.status === 409)) void invalidateStayMoney(qc, stay.patient.id);
      setError(err);
    }
  };

  const what = taking ? "deposit" : "refund";
  const fresh = known ? recorded.filter((r) => !known.includes(r.number)) : [];

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      dismissable={!busy}
      title={known ? `Check before ${taking ? "taking" : "refunding"} it again` : taking ? "Take a deposit" : "Refund the deposit"}
      description={
        <>
          <Ident>{stay.number}</Ident> for <PatientIdentity patient={stay.patient} size="sm" copy={false} />
        </>
      }
      footer={
        known ? undefined : (
          <>
            <Button variant="ghost" onClick={onClose} disabled={busy}>
              Go back
            </Button>
            <Button variant="primary" onClick={() => void save()} loading={busy}>
              {taking ? "Take deposit" : "Refund deposit"}
            </Button>
          </>
        )
      }
    >
      {known ? (
        <UnconfirmedWrite
          title={`We couldn't confirm the ${what}`}
          reloadError={checked ? null : live.error}
          checking={!checked}
          checkingLabel="Reloading the account"
          onReload={() => void reload()}
          reloading={live.isFetching}
          record={
            fresh.length ? (
              <div>
                On record since you sent it:
                <Box component="ul" sx={{ mt: 0.5, mb: 0, pl: 2.5 }}>
                  {fresh.map((r) => (
                    <li key={r.number}>
                      <Ident>{r.number}</Ident>, <MoneyText amount={r.amount} strong />, {paymentMethodLabel[r.method].toLowerCase()},{" "}
                      <DateTimeText iso={r.at} />
                    </li>
                  ))}
                </Box>
              </div>
            ) : (
              <div>No new {what} is on record for this stay.</div>
            )
          }
          actions={
            <>
              {checked && (
                <Button
                  onClick={() => {
                    setKnown(null);
                    setTouched(false);
                  }}
                >
                  {fresh.length ? "None of these is it" : taking ? "Take it again" : "Refund it again"}
                </Button>
              )}
              <Button variant="primary" onClick={onClose}>
                Close
              </Button>
            </>
          }
        >
          The connection dropped before the hospital&apos;s system answered. It may have been recorded: sending it again would
          record it twice.
        </UnconfirmedWrite>
      ) : (
        <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
          <FormError error={error} />
          <Box sx={{ typography: "body2" }}>
            {taking ? (
              <>
                Held now: <MoneyText amount={account.deposit_balance} strong />.
                {toCents(account.position) < 0n && (
                  <>
                    {" "}
                    The bills and bed days so far need <MoneyText amount={fromCents(-toCents(account.position))} strong /> more.
                  </>
                )}
              </>
            ) : (
              <>
                Left after the bills: <MoneyText amount={free} strong />.
              </>
            )}
          </Box>
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
            <Field label={`Amount (${config.currency})`} htmlFor="dep-amount" required error={amountError}>
              <Input
                {...fieldAria("dep-amount", amountError)}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                inputMode="decimal"
                autoComplete="off"
                autoFocus
                sx={{ fontVariantNumeric: "tabular-nums" }}
              />
            </Field>
            <Field label="Method" htmlFor="dep-method" required error={server.method}>
              <Select {...fieldAria("dep-method", server.method)} value={method} onChange={(e) => setMethod(e.target.value as FormPaymentMethod)}>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </Select>
            </Field>
          </Box>
          {method === "cash" && <CashShiftNotice direction={taking ? "in" : "out"} />}
          {taking ? (
            <Field label="Reference" htmlFor="dep-note" optional error={noteError} hint="Card slip or transaction number.">
              <Input {...fieldAria("dep-note", noteError, true)} value={note} onChange={(e) => setNote(e.target.value)} autoComplete="off" />
            </Field>
          ) : (
            <Field label="Reason" htmlFor="dep-note" required error={noteError}>
              <Textarea {...fieldAria("dep-note", noteError)} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          )}
        </Box>
      )}
    </Dialog>
  );
}
