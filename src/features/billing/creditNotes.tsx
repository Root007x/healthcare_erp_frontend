"use client";

import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { CreditKind, CreditNote, CreditNoteListed, CreditNoteReceipt, Invoice } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  DateTimeText,
  Dialog,
  EmptyState,
  Field,
  FormError,
  Ident,
  Input,
  MoneyText,
  Notice,
  Person,
  ReasonDialog,
  Select,
  StatusMark,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Textarea,
  fieldAria,
} from "@/components/ui";
import { CashShiftNotice } from "@/features/cash-shifts/MyShift";
import { preventEnterSubmit, serverFormError } from "@/lib/forms";
import { creditKindHint, creditKindLabel, paymentMethodLabel } from "@/lib/labels";
import { formatMoney, fromCents, normaliseAmount, toCents } from "@/lib/money";
import { METHOD_VALUES, PAYMENT_METHODS, moneyField } from "@/lib/moneyFields";
import { invalidateAfterMoney } from "./api";
import Box from "@mui/material/Box";
import { visuallyHidden } from "@/theme/visuallyHidden";
import Stack from "@mui/material/Stack";

const KINDS: CreditKind[] = ["correction", "discount", "written_off"];

/* --------------------------------------------------------------- rules */

/**
 * Guide 3.9 / 5.3: a credit note is always by someone who didn't handle the bill: not
 * whoever issued it, took a payment on it or claimed it from an insurer.
 */
export function handledBill(inv: Invoice, userId: string | undefined) {
  if (!userId) return false;
  return (
    inv.issued_by?.id === userId ||
    inv.payments.some((p) => p.received_by?.id === userId) ||
    inv.claims.some((c) => c.claimed_by?.id === userId)
  );
}

/** What the invoice still asks of the patient before payments, in cents (backend `bill`). */
function billCents(inv: Invoice) {
  return toCents(inv.total) - toCents(inv.returned) - toCents(inv.credited) - toCents(inv.covered);
}

/** Why the bill can't be lowered now, or null. */
export function lowerReason(inv: Invoice): string | null {
  if (inv.status === "void") return "This invoice is void.";
  if (billCents(inv) <= 0n) {
    return toCents(inv.covered) > 0n
      ? "An insurer or company covers the rest of this invoice."
      : "Nothing on this invoice is left to credit.";
  }
  return null;
}

/**
 * The most a note could take off, as far as the screen can tell (the server checks it
 * again, medicine returns on a line included): the bill, or the line's value after the
 * invoice's discount less earlier credits on it, and for a write-off what is still owed.
 */
function mostCents(inv: Invoice, kind: CreditKind, lineId: string): bigint {
  let most = billCents(inv);
  if (lineId) {
    const line = inv.items.find((l) => l.id === lineId);
    const subtotal = toCents(inv.subtotal);
    if (line && subtotal > 0n) {
      const scaled = toCents(line.amount) * toCents(inv.total);
      const value = (scaled * 2n + subtotal) / (2n * subtotal); // half up
      const earlier = inv.credit_notes
        .filter((n) => n.invoice_item_id === lineId && !n.cancellation)
        .reduce((s, n) => s + toCents(n.amount), 0n);
      if (value - earlier < most) most = value - earlier;
    }
  }
  if (kind === "written_off" && toCents(inv.balance) < most) most = toCents(inv.balance);
  return most < 0n ? 0n : most;
}

/* -------------------------------------------------------------- dialog */

const schema = z.object({
  kind: z.enum(["correction", "discount", "written_off"], { message: "Choose what kind of credit it is." }),
  invoice_item_id: z.string(),
  amount: moneyField({ positive: true }),
  reason: z.string().trim().min(3, "Give a reason of at least 3 characters.").max(500, "Keep it under 500 characters."),
  refund_method: z.union([z.enum(METHOD_VALUES), z.literal("")]),
});
type Input = z.input<typeof schema>;
type Output = z.output<typeof schema>;

/**
 * Lower an issued invoice (guide 3.9, `billing:discount`). If the patient paid more than
 * the lowered bill, the difference goes back in the same step: that needs a method and
 * `billing:refund`, and cash comes out of the user's own shift.
 */
export function CreditNoteDialog({ invoice, onClose }: { invoice: Invoice | null; onClose: () => void }) {
  return invoice ? <CreditNoteForm inv={invoice} onClose={onClose} /> : null;
}

function CreditNoteForm({ inv, onClose }: { inv: Invoice; onClose: () => void }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const [top, setTop] = useState<unknown>(null);
  const [lost, setLost] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<Input, unknown, Output>({
    resolver: zodResolver(schema),
    defaultValues: { kind: "discount", invoice_item_id: "", amount: "", reason: "", refund_method: "" },
  });
  const kind = useWatch({ control, name: "kind" }) as CreditKind;
  const lineId = useWatch({ control, name: "invoice_item_id" });
  const amountRaw = useWatch({ control, name: "amount" });
  const method = useWatch({ control, name: "refund_method" });

  const most = mostCents(inv, kind, lineId);
  const typed = normaliseAmount(amountRaw ?? "");
  const amount = typed && toCents(typed) > 0n ? toCents(typed) : most;
  const owed = toCents(inv.balance);
  const back = amount > owed ? amount - owed : 0n;
  const tooMuch = typed !== null && toCents(typed) > most;
  const correctionBlocked = kind === "correction" && toCents(inv.covered) > 0n;

  const submit = async (v: Output) => {
    setTop(null);
    if (tooMuch) {
      setError("amount", { type: "max", message: `At most ${formatMoney(fromCents(most), inv.currency)} can be credited here.` });
      return;
    }
    if (back > 0n && !v.refund_method) {
      setError("refund_method", { type: "required", message: "Choose how the money goes back." });
      return;
    }
    try {
      const r = await api.post<CreditNoteReceipt>(`/invoices/${inv.id}/credit-notes`, {
        kind: v.kind,
        reason: v.reason,
        amount: typed ?? undefined,
        invoice_item_id: v.invoice_item_id || undefined,
        refund_method: back > 0n ? v.refund_method : undefined,
      });
      invalidateAfterMoney(qc, inv.id);
      toast.success(
        `Credit note ${r.credit_note.number}: ${formatMoney(r.credit_note.amount, r.currency)} off. ${
          toCents(r.balance_after) > 0n ? `Still owed: ${formatMoney(r.balance_after, r.currency)}.` : "Nothing more is owed."
        }`,
      );
      onClose();
    } catch (err) {
      invalidateAfterMoney(qc, inv.id);
      // Never resent blindly (guide 9.3): the invoice reloads behind the dialog.
      if (isApiError(err) && err.networkError) {
        setLost(true);
        return;
      }
      setTop(serverFormError(err, setError, ["kind", "amount", "invoice_item_id", "reason", "refund_method"]));
    }
  };

  if (lost) {
    return (
      <Dialog open onOpenChange={() => onClose()} title="Check before trying again" size="sm">
        <Stack spacing={2}>
          <Notice tone="caution" live="assertive" title="We couldn't confirm the credit note">
            The connection dropped before the server answered, so it may or may not have been issued. Close this and look
            at the invoice&apos;s credit notes before issuing it again.
          </Notice>
          <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
            <Button variant="primary" onClick={onClose} autoFocus>
              Check the invoice
            </Button>
          </Box>
        </Stack>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Lower ${inv.number}`}
      description="A credit note takes an amount off the bill. It is recorded with your name and can be cancelled if it was a mistake."
      size="md"
      dismissable={!isSubmitting}
      confirmDiscard={isDirty}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="credit-note"
            variant="primary"
            loading={isSubmitting}
            disabledReason={
              correctionBlocked
                ? "Hand the insurer's claim back first."
                : back > 0n && !can("billing:refund")
                  ? "Money would go back to the patient, which needs refund permission."
                  : null
            }
          >
            {amount > 0n ? `Take ${formatMoney(fromCents(amount), inv.currency)} off` : "Issue credit note"}
          </Button>
        </>
      }
    >
      <Stack component="form" id="credit-note" onSubmit={handleSubmit(submit)} onKeyDown={preventEnterSubmit} noValidate spacing={2}>
        <FormError error={top} />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
          <Field label="Kind" htmlFor="cn-kind" hint={creditKindHint[kind]} error={errors.kind?.message} required>
            <Select {...fieldAria("cn-kind", errors.kind?.message, true)} {...register("kind")}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {creditKindLabel[k]}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="For"
            htmlFor="cn-line"
            hint="One line, such as a test that wasn't done, or the whole bill."
            error={errors.invoice_item_id?.message}
          >
            <Select {...fieldAria("cn-line", errors.invoice_item_id?.message, true)} {...register("invoice_item_id")}>
              <option value="">The whole bill</option>
              {inv.items.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.description} ({formatMoney(l.amount, inv.currency)})
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label={`Amount (${inv.currency})`}
            htmlFor="cn-amount"
            hint={`Leave empty for all that can be credited: ${formatMoney(fromCents(most), inv.currency)}.`}
            error={errors.amount?.message ?? (tooMuch ? `At most ${formatMoney(fromCents(most), inv.currency)} here.` : undefined)}
            optional
          >
            <Input
              {...fieldAria("cn-amount", errors.amount?.message, true)}
              inputMode="decimal"
              autoComplete="off"
              placeholder={fromCents(most)}
              sx={{ fontVariantNumeric: "tabular-nums" }}
              {...register("amount")}
            />
          </Field>
          {back > 0n && (
            <Field
              label="Money back by"
              htmlFor="cn-method"
              hint="Card, mobile and bank payments go back the way they were paid."
              error={errors.refund_method?.message}
              required
            >
              <Select {...fieldAria("cn-method", errors.refund_method?.message, true)} {...register("refund_method")}>
                <option value="">Choose…</option>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field
            label="Reason"
            htmlFor="cn-reason"
            error={errors.reason?.message}
            required
            sx={{ gridColumn: { sm: "span 2 / span 2" } }}
          >
            <Textarea {...fieldAria("cn-reason", errors.reason?.message, true)} rows={2} maxLength={500} {...register("reason")} />
          </Field>
        </Box>
        {correctionBlocked && (
          <Notice tone="caution" title="An insurer or company has a claim on this invoice">
            Hand the claim back to the patient first, then correct it, or the insurer is still billed its share.
          </Notice>
        )}
        {back > 0n && method === "cash" && <CashShiftNotice direction="out" />}
        <Box component="p" role="status" sx={{ m: 0, typography: "body2" }}>
          {amount > 0n && !tooMuch ? (
            back > 0n ? (
              <>
                Takes <MoneyText amount={fromCents(amount)} currency={inv.currency} strong /> off. They had paid more than
                that leaves, so <MoneyText amount={fromCents(back)} currency={inv.currency} strong /> goes back to{" "}
                {inv.patient.full_name}
                {method ? ` by ${paymentMethodLabel[method].toLowerCase()}` : ""}.
              </>
            ) : (
              <>
                Takes <MoneyText amount={fromCents(amount)} currency={inv.currency} strong /> off. They then owe{" "}
                <MoneyText amount={fromCents(owed - amount)} currency={inv.currency} strong />.
              </>
            )
          ) : null}
        </Box>
      </Stack>
    </Dialog>
  );
}

/* ------------------------------------------------------------- section */

/** The invoice's credit notes, oldest first, cancelled ones too (guide 3.9). */
export function CreditNotesTable({
  inv,
  onCancel,
}: {
  inv: Invoice;
  /** Offered on notes that aren't cancelled, while the invoice isn't void. */
  onCancel?: (note: CreditNote) => void;
}) {
  if (inv.credit_notes.length === 0) {
    return <EmptyState title="No credit notes" sx={{ py: 3 }} />;
  }
  const lineName = (id: string | null) =>
    id ? (inv.items.find((l) => l.id === id)?.description ?? "One line") : "The whole bill";
  return (
    <Table label="Credit notes">
      <THead>
        <tr>
          <TH>Number</TH>
          <TH>Kind</TH>
          <TH>For</TH>
          <TH>Reason</TH>
          <TH>Issued</TH>
          <TH align="right">Amount</TH>
          {onCancel && (
            <TH>
              <Box component="span" sx={visuallyHidden}>
                Actions
              </Box>
            </TH>
          )}
        </tr>
      </THead>
      <TBody>
        {inv.credit_notes.map((n) => {
          const back = n.refunds.reduce((s, r) => s + toCents(r.amount), 0n);
          return (
            <TR key={n.id} muted={!!n.cancellation}>
              <TD>
                <Ident>{n.number}</Ident>
                {n.cancellation && (
                  <Box sx={{ mt: 0.5 }}>
                    <StatusMark tone="muted">Cancelled</StatusMark>
                  </Box>
                )}
              </TD>
              <TD>{creditKindLabel[n.kind]}</TD>
              <TD>{lineName(n.invoice_item_id)}</TD>
              <TD sx={{ maxWidth: 320 }}>
                {n.reason}
                {n.cancellation && (
                  <Box sx={{ mt: 0.5, typography: "caption", color: "text.muted" }}>
                    Cancelled <DateTimeText iso={n.cancellation.cancelled_at} /> by{" "}
                    <Person person={n.cancellation.cancelled_by} />: {n.cancellation.reason}
                  </Box>
                )}
              </TD>
              <TD>
                <DateTimeText iso={n.issued_at} />
                <Box sx={{ typography: "caption", color: "text.muted" }}>
                  <Person person={n.issued_by} />
                </Box>
              </TD>
              <TD align="right">
                <MoneyText amount={n.amount} currency={inv.currency} />
                {back > 0n && (
                  <Box sx={{ typography: "caption", color: "text.muted" }}>
                    <MoneyText amount={fromCents(back)} currency={inv.currency} /> given back
                  </Box>
                )}
              </TD>
              {onCancel && (
                <TD align="right">
                  {!n.cancellation && inv.status !== "void" && (
                    <Button size="sm" variant="ghost" onClick={() => onCancel(n)}>
                      Cancel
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

/** Cancelling a note made by mistake: the patient owes it again, money given back included. */
export function CancelCreditNoteDialog({
  note,
  currency,
  onClose,
  onDone,
}: {
  note: CreditNote | null;
  currency: string;
  onClose: () => void;
  onDone?: () => void;
}) {
  const qc = useQueryClient();
  const back = note ? note.refunds.reduce((s, r) => s + toCents(r.amount), 0n) : 0n;
  return (
    <ReasonDialog
      open={!!note}
      onOpenChange={(o) => !o && onClose()}
      title={note ? `Cancel credit note ${note.number}?` : ""}
      consequence={
        note ? (
          <p>
            The patient owes <MoneyText amount={note.amount} currency={currency} strong /> again
            {back > 0n ? (
              <>
                , including the <MoneyText amount={fromCents(back)} currency={currency} /> that was given back with it
              </>
            ) : null}
            . Use this only for a credit note made by mistake.
          </p>
        ) : null
      }
      confirmLabel="Cancel credit note"
      cancelLabel="Keep it"
      onConfirm={async (reason) => {
        if (!note) return;
        try {
          await api.post<CreditNoteListed>(`/credit-notes/${note.id}/cancellation`, { reason });
          toast.success(`Credit note ${note.number} cancelled`);
          onDone?.();
        } finally {
          // Cancelling twice is refused, so a lost response is safe to check by reloading.
          invalidateAfterMoney(qc, note.invoice_id);
          void qc.invalidateQueries({ queryKey: ["credit-notes"] });
        }
      }}
    />
  );
}
