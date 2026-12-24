"use client";

import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/api/client";
import { useOpenClaims, usePayerPayment, usePayerPayments } from "@/api/payers";
import type { Claim, Payer, PayerPayment, PayerPaymentSummary } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  Checkbox,
  DateInput,
  DateTimeText,
  Dialog,
  ErrorNotice,
  Field,
  FormError,
  Ident,
  Input,
  KeyValues,
  LoadingBlock,
  MoneyText,
  Notice,
  Pagination,
  ReasonDialog,
  Section,
  Select,
  Table,
  TBody,
  TD,
  TextLink,
  TH,
  THead,
  TR,
  fieldAria,
} from "@/components/ui";
import { PdfButton } from "@/components/print/PdfButton";
import { paymentMethodLabel } from "@/lib/labels";
import { formatMoney, fromCents, toCents } from "@/lib/money";
import { positiveAmount, type FormPaymentMethod } from "@/lib/moneyFields";
import { isValidDay } from "@/lib/time";
import { CheckFirst, isOwnClaim, PAYER_METHODS, ReversalNote, useRefreshMoney, wasLost } from "./claimBits";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import { visuallyHidden } from "@/theme/visuallyHidden";

const LIMIT = 20;
/** The most claims one payment may settle (backend `PayerPaymentCreate`). */
const MAX_CLAIMS = 500;

/* ----------------------------------------------------------- open claims */

/** What the payer still owes, oldest first, as its statement lists it. */
export function OpenClaimsSection({ payer }: { payer: Payer }) {
  const { data, error, refetch } = useOpenClaims(payer.id);
  const claims = data && oldestFirst(data);
  return (
    <Section
      title={claims ? `Open claims (${claims.length})` : "Open claims"}
      description={claims && claims.length > 0 ? <>{payer.name} owes <MoneyText amount={sum(claims)} strong /> in all.</> : undefined}
      actions={<TextLink href={`/billing/claims?payer=${payer.id}&show=all`}>All its claims</TextLink>}
    >
      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} compact />
      ) : !claims ? (
        <LoadingBlock label="Loading open claims" sx={{ py: 2 }} />
      ) : claims.length === 0 ? (
        <Muted>Nothing is outstanding.</Muted>
      ) : (
        <Table label="Open claims">
          <THead>
            <tr>
              <TH>Claim</TH>
              <TH>Patient</TH>
              <TH>Invoice</TH>
              <TH>Made</TH>
              <TH align="right">Billed</TH>
              <TH align="right">Outstanding</TH>
            </tr>
          </THead>
          <TBody>
            {claims.map((c) => (
              <TR key={c.id}>
                <TD>
                  <TextLink href={`/billing/claims/${c.id}`}>
                    <Ident>{c.number}</Ident>
                  </TextLink>
                </TD>
                <TD>
                  {c.patient.full_name}
                  <Box sx={{ typography: "caption", color: "text.secondary" }}>
                    Member <Ident>{c.member_number}</Ident>
                  </Box>
                </TD>
                <TD>
                  <Ident>{c.invoice.number}</Ident>
                </TD>
                <TD>
                  <DateTimeText iso={c.claimed_at} />
                </TD>
                <TD align="right">
                  <MoneyText amount={c.amount} />
                </TD>
                <TD align="right">
                  <MoneyText amount={c.outstanding} />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Section>
  );
}

const oldestFirst = (claims: Claim[]) => [...claims].sort((a, b) => a.claimed_at.localeCompare(b.claimed_at));
const sum = (claims: Claim[]) => fromCents(claims.reduce((s, c) => s + toCents(c.outstanding), 0n));

function Muted({ children }: { children: string }) {
  return (
    <Box component="p" sx={{ m: 0, typography: "body2", color: "text.secondary" }}>
      {children}
    </Box>
  );
}

/** The bill to send the payer: its open claims made in a period, or all of them (guide 3.14). */
export function StatementSection({ payer }: { payer: Payer }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const wrong = isValidDay(from) && isValidDay(to) && from > to ? "The start day is after the end day." : undefined;
  return (
    <Section title="Statement to send" description="A PDF of its open claims, naming each patient, for the payer to pay from. Leave the days empty for all of them.">
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: 1.5 }}>
        <Field label="Claims made from" htmlFor="st-from">
          <DateInput {...fieldAria("st-from")} value={from} min="1900-01-01" max="2999-12-31" onChange={(e) => setFrom(e.target.value)} sx={{ width: "176px" }} />
        </Field>
        <Field label="To" htmlFor="st-to" error={wrong}>
          <DateInput {...fieldAria("st-to", wrong)} value={to} min={from || "1900-01-01"} max="2999-12-31" onChange={(e) => setTo(e.target.value)} sx={{ width: "176px" }} />
        </Field>
        <Box sx={{ pb: 2.5 }}>
          <PdfButton
            path={`/payers/${payer.id}/statement/pdf`}
            filename="statement-of-claims.pdf"
            query={{ claimed_from: isValidDay(from) ? from : undefined, claimed_to: isValidDay(to) ? to : undefined }}
            disabledReason={wrong ?? null}
          >
            Print statement
          </PdfButton>
        </Box>
      </Box>
    </Section>
  );
}

/* -------------------------------------------------------------- payments */

export function PayerPaymentsSection({ payer }: { payer: Payer }) {
  const [offset, setOffset] = useState(0);
  const { data, error, refetch } = usePayerPayments(payer.id, { offset, limit: LIMIT });
  const [showing, setShowing] = useState<PayerPaymentSummary | null>(null);
  return (
    <Section title="Payments received">
      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} compact />
      ) : !data ? (
        <LoadingBlock label="Loading its payments" sx={{ py: 2 }} />
      ) : data.total === 0 ? (
        <Muted>Nothing received yet.</Muted>
      ) : (
        <>
          <Table label="Payments received">
            <THead>
              <tr>
                <TH>Payment</TH>
                <TH>Received</TH>
                <TH>Method</TH>
                <TH align="right">Amount</TH>
                <TH>
                  <Box component="span" sx={visuallyHidden}>
                    Actions
                  </Box>
                </TH>
              </tr>
            </THead>
            <TBody>
              {data.items.map((p) => (
                <TR key={p.id} muted={!!p.reversal}>
                  <TD>
                    <Ident>{p.number}</Ident>
                    {p.reversal && <ReversalNote verb="Reversed" reversal={p.reversal} />}
                  </TD>
                  <TD>
                    <DateTimeText iso={p.received_at} />
                    <Box sx={{ typography: "caption", color: "text.secondary" }}>{p.received_by.full_name}</Box>
                  </TD>
                  <TD>
                    {paymentMethodLabel[p.method]}
                    <Box sx={{ typography: "caption", color: "text.secondary" }}>{p.reference}</Box>
                  </TD>
                  <TD align="right">
                    <Box component="span" sx={p.reversal ? { textDecoration: "line-through" } : undefined}>
                      <MoneyText amount={p.amount} />
                    </Box>
                  </TD>
                  <TD align="right" sx={{ py: 0.75 }}>
                    <Button size="sm" variant="ghost" onClick={() => setShowing(p)} aria-label={`Open payment ${p.number}`}>
                      Open
                    </Button>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          {data.total > LIMIT && <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="payments" />}
        </>
      )}
      {showing && <PaymentDialog summary={showing} onClose={() => setShowing(null)} />}
    </Section>
  );
}

/** Which claims a payment settled, and reversing one that bounced. */
function PaymentDialog({ summary, onClose }: { summary: PayerPaymentSummary; onClose: () => void }) {
  const { can } = useAuth();
  const refresh = useRefreshMoney();
  const { data, error, refetch } = usePayerPayment(summary.id);
  const [reversing, setReversing] = useState(false);
  const p = data ?? summary;

  if (reversing)
    return (
      <ReasonDialog
        open
        onOpenChange={(o) => !o && onClose()}
        title={`Reverse payment ${p.number}?`}
        consequence={
          <p>
            For a cheque that bounced or a payment entered wrongly. {p.payer.name} will owe the <MoneyText amount={p.amount} strong /> again, on
            every claim it settled. This can&apos;t be undone; a payment that does arrive is recorded anew.
          </p>
        }
        confirmLabel="Reverse payment"
        // Refused the second time ("already reversed"), so sending the reason again is safe.
        onConfirm={async (reason) => {
          try {
            await api.post<PayerPayment>(`/payer-payments/${p.id}/reversal`, { reason });
            toast.success(`${p.number} reversed`);
          } finally {
            refresh();
          }
        }}
      />
    );

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Payment ${p.number}`}
      size="md"
      footer={
        <>
          {can("claims:settle") && !p.reversal && (
            <Button variant="quiet-danger" onClick={() => setReversing(true)} sx={{ mr: "auto" }}>
              Reverse payment
            </Button>
          )}
          <Button variant="primary" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      <Stack spacing={2}>
        <KeyValues
          items={[
            { label: "From", value: p.payer.name },
            { label: "Amount", value: <MoneyText amount={p.amount} strong /> },
            { label: "Received", value: <><DateTimeText iso={p.received_at} /> by {p.received_by.full_name}</> },
            { label: paymentMethodLabel[p.method], value: p.reference },
          ]}
        />
        {p.reversal && <ReversalNote verb="Reversed" reversal={p.reversal} />}
        {error ? (
          <ErrorNotice error={error} onRetry={() => refetch()} compact />
        ) : !data ? (
          <LoadingBlock label="Loading the claims" sx={{ py: 2 }} />
        ) : (
          <Table label="Claims it settled">
            <THead>
              <tr>
                <TH>Claim</TH>
                <TH align="right">Amount</TH>
              </tr>
            </THead>
            <TBody>
              {data.claims.map((l) => (
                <TR key={l.claim_id}>
                  <TD>
                    <TextLink href={`/billing/claims/${l.claim_id}`}>
                      <Ident>{l.claim_number}</Ident>
                    </TextLink>
                  </TD>
                  <TD align="right">
                    <MoneyText amount={l.amount} />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Stack>
    </Dialog>
  );
}

/* ------------------------------------------------------ recording a payment */

/**
 * One transfer or cheque, split over the claims it settles as the payer said (guide 3.9,
 * `claims:settle`). All or nothing: one amount too large and the server records none of it.
 */
export function RecordPaymentDialog({ payer, onClose }: { payer: Payer; onClose: () => void }) {
  const { user } = useAuth();
  const refresh = useRefreshMoney();
  const open = useOpenClaims(payer.id);
  const claims = open.data ? oldestFirst(open.data) : [];
  /** Ticked claims and the amount typed for each. */
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [method, setMethod] = useState<FormPaymentMethod>("bank_transfer");
  const [reference, setReference] = useState("");
  const [tried, setTried] = useState(false);
  const [top, setTop] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState(false);

  // Only what is still open counts: a claim settled meanwhile drops out of the list and the total.
  const chosen = claims.filter((c) => c.id in picked);
  const problemOf = (c: Claim) => {
    const a = positiveAmount(picked[c.id]);
    return !a ? "Enter an amount above zero." : toCents(a) > toCents(c.outstanding) ? `At most ${formatMoney(c.outstanding)}.` : null;
  };
  const total = chosen.reduce((s, c) => s + toCents(positiveAmount(picked[c.id]) ?? "0"), 0n);
  const own = claims.filter((c) => isOwnClaim(c, user?.id));
  const referenceProblem = tried && !reference.trim() ? "The transfer or cheque number." : undefined;
  const pickProblem = tried && chosen.length === 0 ? "Tick the claims this payment is for." : chosen.length > MAX_CLAIMS ? `At most ${MAX_CLAIMS} claims in one payment.` : null;

  const toggle = (c: Claim, on: boolean) =>
    setPicked((p) => {
      const next = { ...p };
      if (on) next[c.id] = c.outstanding;
      else delete next[c.id];
      return next;
    });

  const save = async () => {
    setTried(true);
    setTop(null);
    if (!reference.trim() || chosen.length === 0 || chosen.length > MAX_CLAIMS || chosen.some(problemOf)) return;
    setBusy(true);
    try {
      const p = await api.post<PayerPayment>(`/payers/${payer.id}/payments`, {
        method,
        reference: reference.trim(),
        claims: chosen.map((c) => ({ claim_id: c.id, amount: positiveAmount(picked[c.id]) })),
      });
      toast.success(`${p.number}: ${formatMoney(p.amount)} from ${payer.name} recorded`);
      onClose();
    } catch (err) {
      if (wasLost(err)) setGone(true);
      else setTop(err);
    } finally {
      refresh();
      setBusy(false);
    }
  };

  if (gone) return <CheckFirst what="the payment" where={`${payer.name}'s payments`} onClose={onClose} />;
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Payment from ${payer.name}`}
      description="Tick the claims it pays, and correct any amount the payer cut."
      size="lg"
      dismissable={!busy}
      confirmDiscard={chosen.length > 0 || !!reference}
      footer={
        <>
          <Box role="status" sx={{ mr: "auto", typography: "body2" }}>
            {chosen.length} {chosen.length === 1 ? "claim" : "claims"}, <MoneyText amount={fromCents(total)} strong />
          </Box>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} loading={busy}>
            Record payment
          </Button>
        </>
      }
    >
      <Stack spacing={2}>
        <FormError error={top} />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
          <Field label="Method" htmlFor="pp-method" hint="A cheque counts as a bank transfer." required>
            <Select {...fieldAria("pp-method", undefined, true)} value={method} onChange={(e) => setMethod(e.target.value as FormPaymentMethod)}>
              {PAYER_METHODS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Reference" htmlFor="pp-ref" error={referenceProblem} hint="Transfer or cheque number." required>
            <Input {...fieldAria("pp-ref", referenceProblem, true)} maxLength={100} autoComplete="off" value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>
        </Box>
        {own.length > 0 && (
          <Notice tone="info" title="Some of these are your own claims">
            Someone else has to settle {own.map((c) => c.number).join(", ")}, because you made {own.length === 1 ? "it" : "them"}.
          </Notice>
        )}
        {pickProblem && (
          <Box component="p" role="alert" sx={{ m: 0, typography: "body2", color: "error.main" }}>
            {pickProblem}
          </Box>
        )}
        {open.error ? (
          <ErrorNotice error={open.error} onRetry={() => open.refetch()} compact />
        ) : !open.data ? (
          <LoadingBlock label="Loading open claims" sx={{ py: 2 }} />
        ) : (
          <Table label="Claims this payment is for">
            <THead>
              <tr>
                <TH>Claim</TH>
                <TH>Patient</TH>
                <TH align="right">Outstanding</TH>
                <TH align="right">Paid now</TH>
              </tr>
            </THead>
            <TBody>
              {claims.map((c) => {
                const on = c.id in picked;
                const mine = isOwnClaim(c, user?.id);
                const problem = on && tried ? problemOf(c) : null;
                return (
                  <TR key={c.id} muted={mine}>
                    <TD>
                      <Checkbox checked={on} disabled={mine || busy} onChange={(e) => toggle(c, e.target.checked)} label={<Ident>{c.number}</Ident>} />
                    </TD>
                    <TD>
                      {c.patient.full_name}
                      <Box sx={{ typography: "caption", color: "text.secondary" }}>
                        Member <Ident>{c.member_number}</Ident>, <Ident>{c.invoice.number}</Ident>
                      </Box>
                    </TD>
                    <TD align="right">
                      <MoneyText amount={c.outstanding} />
                    </TD>
                    <TD align="right" sx={{ width: 160 }}>
                      {on && (
                        <>
                          <Input
                            aria-label={`Paid now on ${c.number}`}
                            aria-invalid={!!problem}
                            inputMode="decimal"
                            autoComplete="off"
                            disabled={busy}
                            value={picked[c.id]}
                            onChange={(e) => setPicked((p) => ({ ...p, [c.id]: e.target.value }))}
                            sx={{ fontVariantNumeric: "tabular-nums", textAlign: "right" }}
                          />
                          {problem && (
                            <Box role="alert" sx={{ typography: "caption", color: "error.main" }}>
                              {problem}
                            </Box>
                          )}
                        </>
                      )}
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Stack>
    </Dialog>
  );
}
