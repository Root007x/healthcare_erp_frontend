"use client";

import { useState, type ReactNode } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Printer } from "lucide-react";
import { api, isApiError } from "@/api/client";
import type { PatientSummary, Payment, RefundReceipt } from "@/api/types";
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
import { applyServerErrors, preventEnterSubmit } from "@/lib/forms";
import { paymentMethodLabel } from "@/lib/labels";
import { formatMoney, normaliseAmount, toCents } from "@/lib/money";
import { billingKeys, invalidateAfterMoney, usePayment } from "./api";
import { METHOD_VALUES, PAYMENT_METHODS, moneyField, positiveAmount } from "./moneyFields";
import { PrintSheet, ReceiptPaper, printNow } from "./print";
import { RefundReceiptDocument } from "./receipts";
import { UnconfirmedWrite } from "./UnconfirmedWrite";

const refundSchema = z.object({
  amount: moneyField({ positive: true, required: true }),
  method: z.enum(METHOD_VALUES, { message: "Choose how the money goes back." }),
  reason: z
    .string()
    .trim()
    .min(3, "Give a reason of at least 3 characters.")
    .max(500, "Keep it under 500 characters."),
});
type RefundInput = z.input<typeof refundSchema>;
type RefundOutput = z.output<typeof refundSchema>;

type Stage =
  | { kind: "form" }
  | { kind: "receipt"; receipt: RefundReceipt }
  /** `known`: refund numbers on the payment when the request was sent. */
  | { kind: "unconfirmed"; known: string[]; reloaded: boolean };

/**
 * Refund one payment, then the refund receipt. Opened from the payment or from its
 * invoice. Never retried blindly (guide 9.3): after a lost response the payment is
 * reloaded and its refunds shown.
 */
export function RefundDialog({
  payment: initial,
  invoiceNumber,
  patient,
  currency,
  onClose,
}: {
  /** The payment as the opening page has it; the dialog reads it fresh as well. */
  payment: Payment;
  invoiceNumber: string | null;
  patient: PatientSummary | null;
  currency: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const live = usePayment(initial.id);
  const payment = live.data ?? initial;
  const [stage, setStage] = useState<Stage>({ kind: "form" });
  const [topError, setTopError] = useState<string | null>(null);

  const reload = async () => {
    const r = await live.refetch();
    if (r.status === "success") setStage((s) => (s.kind === "unconfirmed" ? { ...s, reloaded: true } : s));
  };

  const {
    register,
    handleSubmit,
    setError,
    reset,
    control,
    formState: { errors, isSubmitting },
  } = useForm<RefundInput, unknown, RefundOutput>({
    resolver: zodResolver(refundSchema),
    defaultValues: { amount: payment.refundable, method: payment.method, reason: "" },
  });
  const amount = positiveAmount(useWatch({ control, name: "amount" }));
  const method = useWatch({ control, name: "method" });

  const submit = async (values: RefundOutput) => {
    setTopError(null);
    const value = normaliseAmount(values.amount)!;
    if (toCents(value) > toCents(payment.refundable)) {
      setError("amount", {
        type: "max",
        message: `At most ${formatMoney(payment.refundable, currency)} can be refunded on this payment.`,
      });
      return;
    }
    try {
      const receipt = await api.post<RefundReceipt>(`/payments/${payment.id}/refunds`, {
        amount: value,
        method: values.method,
        reason: values.reason,
      });
      invalidateAfterMoney(qc, payment.invoice_id);
      void qc.invalidateQueries({ queryKey: billingKeys.payment(payment.id) });
      toast.success("Payment refunded");
      setStage({ kind: "receipt", receipt });
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        const known = payment.refunds.map((r) => r.number);
        invalidateAfterMoney(qc, payment.invoice_id);
        setStage({ kind: "unconfirmed", known, reloaded: false });
        void reload();
        return;
      }
      if (isApiError(err) && (err.status === 400 || err.status === 409)) {
        void live.refetch();
        invalidateAfterMoney(qc, payment.invoice_id);
      }
      setTopError(applyServerErrors(err, setError, ["amount", "method", "reason"]));
    }
  };

  const title =
    stage.kind === "receipt" ? "Payment refunded" : stage.kind === "unconfirmed" ? "Check before refunding again" : "Refund payment";
  const recent = stage.kind === "unconfirmed" ? payment.refunds.filter((r) => !stage.known.includes(r.number)) : [];
  const reloaded = stage.kind === "unconfirmed" && stage.reloaded;
  const reloadError = reloaded ? null : live.error;

  let body: ReactNode;
  if (stage.kind === "receipt") {
    body = (
      <div className="space-y-4">
        <div className="rounded-md border border-rule px-4 py-3">
          <RefundReceiptDocument receipt={stage.receipt} patient={patient} />
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-rule pt-3">
          <Button icon={<Printer className="size-4" />} onClick={printNow}>
            Print refund receipt
          </Button>
          <Button variant="primary" onClick={onClose} autoFocus>
            Done
          </Button>
        </div>
      </div>
    );
  } else if (stage.kind === "unconfirmed") {
    body = (
      <UnconfirmedWrite
        title="We couldn't confirm the refund"
        reloadError={reloadError}
        checking={!reloaded}
        checkingLabel="Reloading the payment"
        onReload={() => void reload()}
        reloading={live.isFetching}
        record={
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-md bg-paper px-3 py-2">
              <span className="text-sm text-ink-2">Can still be refunded</span>
              <MoneyText amount={payment.refundable} currency={currency} strong className="text-lg" />
            </div>
            {recent.length > 0 ? (
              <div>
                <p className="mb-1 text-sm font-semibold">New on this payment since you pressed Refund</p>
                <ul className="divide-y divide-rule text-sm">
                  {recent.map((r) => (
                    <li key={r.number} className="flex flex-wrap items-baseline justify-between gap-2 py-1.5">
                      <Ident>{r.number}</Ident>
                      <span className="text-ink-2">
                        {paymentMethodLabel[r.method]} · <DateTimeText iso={r.refunded_at} mode="time" />
                      </span>
                      <MoneyText amount={r.amount} currency={currency} strong />
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-sm text-ink-2">If one of these is the refund you just made, it was recorded.</p>
              </div>
            ) : (
              <p className="text-sm text-ink-2">No new refund is recorded on this payment. You can refund it again if it&apos;s still needed.</p>
            )}
          </>
        }
        actions={
          <>
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            {reloaded && !reloadError && toCents(payment.refundable) > 0n && (
              <Button
                onClick={() => {
                  reset({ amount: payment.refundable, method: payment.method, reason: "" });
                  setStage({ kind: "form" });
                }}
              >
                {recent.length > 0 ? "Make another refund" : "Refund it again"}
              </Button>
            )}
          </>
        }
      >
        The connection dropped before the server answered, so it may or may not have been recorded. Don&apos;t refund again
        until you&apos;ve checked the refunds below.
      </UnconfirmedWrite>
    );
  } else {
    body = (
      <form onSubmit={handleSubmit(submit)} onKeyDown={preventEnterSubmit} noValidate className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-md bg-paper px-3 py-2">
          <span className="text-sm text-ink-2">Can still be refunded</span>
          <MoneyText amount={payment.refundable} currency={currency} strong className="text-lg" />
        </div>
        <FormError message={topError} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`Amount (${currency})`} htmlFor="refund-amount" error={errors.amount?.message} required>
            <Input
              {...fieldAria("refund-amount", errors.amount?.message)}
              inputMode="decimal"
              autoComplete="off"
              className="tabular"
              autoFocus
              {...register("amount")}
            />
          </Field>
          <Field label="Method" htmlFor="refund-method" error={errors.method?.message} required>
            <Select {...fieldAria("refund-method", errors.method?.message)} {...register("method")}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Reason" htmlFor="refund-reason" error={errors.reason?.message} required className="sm:col-span-2">
            <Textarea
              {...fieldAria("refund-reason", errors.reason?.message)}
              rows={3}
              maxLength={500}
              {...register("reason")}
            />
          </Field>
        </div>
        <p className="text-sm text-ink">
          {amount && toCents(amount) <= toCents(payment.refundable) ? (
            <>
              <MoneyText amount={amount} currency={currency} strong /> goes back to{" "}
              {patient ? (
                <>
                  {patient.full_name} (<Ident>{patient.patient_number}</Ident>)
                </>
              ) : (
                "the patient"
              )}{" "}
              by {paymentMethodLabel[method]?.toLowerCase() ?? "the chosen method"}.
              {invoiceNumber ? (
                <>
                  {" "}
                  Invoice <Ident>{invoiceNumber}</Ident> will then have <MoneyText amount={amount} currency={currency} /> more
                  owed.
                </>
              ) : null}{" "}
              This can&apos;t be undone.
            </>
          ) : null}
        </p>
        <div className="flex flex-wrap justify-end gap-2 border-t border-rule pt-3">
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Go back
          </Button>
          <Button type="submit" variant="danger" loading={isSubmitting}>
            {amount ? `Refund ${formatMoney(amount, currency)}` : "Refund payment"}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <>
      {stage.kind === "receipt" && (
        <PrintSheet exclusive>
          <ReceiptPaper>
            <RefundReceiptDocument receipt={stage.receipt} patient={patient} />
          </ReceiptPaper>
        </PrintSheet>
      )}
      <Dialog
        open
        onOpenChange={(o) => {
          if (!o && !isSubmitting) onClose();
        }}
        title={title}
        description={
          <>
            Receipt <Ident>{payment.receipt_number}</Ident>
            {patient && (
              <>
                {" "}
                for <PatientIdentity patient={patient} size="sm" copy={false} />
              </>
            )}
          </>
        }
        dismissable={!isSubmitting}
      >
        {body}
      </Dialog>
    </>
  );
}
