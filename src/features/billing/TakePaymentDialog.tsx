"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Printer } from "lucide-react";
import { api, isApiError } from "@/api/client";
import type { PaymentReceipt } from "@/api/types";
import {
  Button,
  DateTimeText,
  Dialog,
  ErrorNotice,
  Field,
  FormError,
  Ident,
  Input,
  LoadingBlock,
  MoneyText,
  Notice,
  PatientIdentity,
  Select,
  fieldAria,
} from "@/components/ui";
import { applyServerErrors, preventEnterSubmit } from "@/lib/forms";
import { paymentMethodLabel } from "@/lib/labels";
import { formatMoney, normaliseAmount, toCents } from "@/lib/money";
import { invalidateAfterMoney, useInvoice, type BillingInvoice } from "./api";
import { METHOD_VALUES, PAYMENT_METHODS, changeDue, moneyField, positiveAmount } from "./moneyFields";
import { PrintSheet, ReceiptPaper, printNow } from "./print";
import { PaymentReceiptDocument, personName, receiptData } from "./receipts";
import { UnconfirmedWrite } from "./UnconfirmedWrite";

const paymentSchema = z.object({
  amount: moneyField({ positive: true, required: true }),
  method: z.enum(METHOD_VALUES, { message: "Choose how they paid." }),
  reference: z
    .string()
    .trim()
    .max(100, "Keep the reference under 100 characters."),
});
type PaymentInput = z.input<typeof paymentSchema>;
type PaymentOutput = z.output<typeof paymentSchema>;

/**
 * Take a payment on one invoice, then show the receipt. Never retried blindly: after a
 * lost response the invoice is reloaded and what's recorded is shown (guide 9.3).
 */
export function TakePaymentDialog({ invoiceId, onClose }: { invoiceId: string | null; onClose: () => void }) {
  if (!invoiceId) return null;
  return <TakePaymentFlow key={invoiceId} invoiceId={invoiceId} onClose={onClose} />;
}

type Stage =
  | { kind: "form" }
  | { kind: "receipt"; receipt: PaymentReceipt }
  /** `known`: payment ids on the invoice when the request was sent. */
  | { kind: "unconfirmed"; known: string[]; reloaded: boolean };

function TakePaymentFlow({ invoiceId, onClose }: { invoiceId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: invoice, error: loadError, refetch, isFetching } = useInvoice(invoiceId);
  const [stage, setStage] = useState<Stage>({ kind: "form" });
  const [topError, setTopError] = useState<string | null>(null);

  const reload = async () => {
    const r = await refetch();
    if (r.status === "success") setStage((s) => (s.kind === "unconfirmed" ? { ...s, reloaded: true } : s));
  };

  const title =
    stage.kind === "receipt" ? "Payment taken" : stage.kind === "unconfirmed" ? "Check before taking it again" : "Take payment";

  return (
    <>
      {stage.kind === "receipt" && invoice && (
        <PrintSheet exclusive>
          <ReceiptPaper>
            <PaymentReceiptDocument data={receiptData(stage.receipt)} patient={invoice.patient} />
          </ReceiptPaper>
        </PrintSheet>
      )}
      <PaymentDialogShell
        title={title}
        description={
          invoice ? (
            <>
              <Ident>{invoice.number}</Ident> for <PatientIdentity patient={invoice.patient} size="sm" copy={false} />
            </>
          ) : undefined
        }
        onClose={onClose}
      >
        {(setBusy) =>
          loadError && !invoice ? (
            <ErrorNotice error={loadError} onRetry={() => refetch()} />
          ) : !invoice ? (
            <LoadingBlock label="Loading the invoice" />
          ) : stage.kind === "receipt" ? (
            <ReceiptStage receipt={stage.receipt} invoice={invoice} onClose={onClose} />
          ) : stage.kind === "unconfirmed" ? (
            <UnconfirmedStage
              invoice={invoice}
              known={stage.known}
              reloaded={stage.reloaded}
              reloading={isFetching}
              reloadError={stage.reloaded ? null : loadError}
              onReload={() => void reload()}
              onAgain={() => {
                setTopError(null);
                setStage({ kind: "form" });
              }}
              onClose={onClose}
            />
          ) : (
            <PaymentForm
              invoice={invoice}
              topError={topError}
              setBusy={setBusy}
              onCancel={onClose}
              onSubmit={async (values) => {
                setTopError(null);
                const amount = normaliseAmount(values.amount)!;
                try {
                  const receipt = await api.post<PaymentReceipt>(`/invoices/${invoice.id}/payments`, {
                    amount,
                    method: values.method,
                    reference: values.reference ? values.reference : undefined,
                  });
                  invalidateAfterMoney(qc, invoice.id);
                  toast.success("Payment taken");
                  setStage({ kind: "receipt", receipt });
                  return null;
                } catch (err) {
                  if (isApiError(err) && err.networkError) {
                    // It may have been recorded. Don't retry: reload and show what's there.
                    const known = (invoice.payments ?? []).map((p) => p.id);
                    invalidateAfterMoney(qc, invoice.id);
                    setStage({ kind: "unconfirmed", known, reloaded: false });
                    void reload();
                    return null;
                  }
                  if (isApiError(err) && (err.status === 400 || err.status === 409)) {
                    // "That's more than the X still owed", "already fully paid", "void": reload.
                    void refetch();
                    invalidateAfterMoney(qc, invoice.id);
                  }
                  return err;
                }
              }}
              onServerError={setTopError}
            />
          )
        }
      </PaymentDialogShell>
    </>
  );
}

/** Dialog that can't be dismissed while the write is in flight. */
function PaymentDialogShell({
  title,
  description,
  onClose,
  children,
}: {
  title: string;
  description?: ReactNode;
  onClose: () => void;
  children: (setBusy: (b: boolean) => void) => ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
      title={title}
      description={description}
      size="md"
      dismissable={!busy}
    >
      {children(setBusy)}
    </Dialog>
  );
}

function PaymentForm({
  invoice,
  topError,
  setBusy,
  onCancel,
  onSubmit,
  onServerError,
}: {
  invoice: BillingInvoice;
  topError: string | null;
  setBusy: (b: boolean) => void;
  onCancel: () => void;
  onSubmit: (v: PaymentOutput) => Promise<unknown>;
  onServerError: (m: string | null) => void;
}) {
  const balanceCents = toCents(invoice.balance);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    control,
    formState: { errors, isSubmitting },
  } = useForm<PaymentInput, unknown, PaymentOutput>({
    resolver: zodResolver(paymentSchema),
    defaultValues: { amount: balanceCents > 0n ? invoice.balance : "", method: "cash", reference: "" },
  });
  const amountRaw = useWatch({ control, name: "amount" });
  const method = useWatch({ control, name: "method" });
  const amount = positiveAmount(amountRaw);
  const [handedOver, setHandedOver] = useState("");
  const change = method === "cash" ? changeDue(amount, handedOver) : null;

  // The balance this dialog opened with. When a refused payment reloads the invoice and
  // the balance has moved (someone else took a payment), offer the new balance instead.
  const [openedBalance] = useState(invoice.balance);
  const balanceMoved = invoice.balance !== openedBalance;
  useEffect(() => {
    if (balanceMoved) setValue("amount", toCents(invoice.balance) > 0n ? invoice.balance : "", { shouldValidate: true });
  }, [balanceMoved, invoice.balance, setValue]);

  useEffect(() => setBusy(isSubmitting), [isSubmitting, setBusy]);

  const blocked =
    invoice.status === "void"
      ? "This invoice is void."
      : balanceCents <= 0n
        ? "This invoice is already fully paid."
        : null;

  const submit = async (values: PaymentOutput) => {
    const cents = toCents(normaliseAmount(values.amount));
    if (cents > toCents(invoice.balance)) {
      setError("amount", {
        type: "max",
        message: `That's more than the ${formatMoney(invoice.balance, invoice.currency)} still owed.`,
      });
      return;
    }
    const err = await onSubmit(values);
    if (err) onServerError(applyServerErrors(err, setError, ["amount", "method", "reference"]));
  };

  return (
    <form onSubmit={handleSubmit(submit)} onKeyDown={preventEnterSubmit} noValidate className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-md bg-paper px-3 py-2">
        <span className="text-sm text-ink-2">Still owed</span>
        <MoneyText amount={invoice.balance} currency={invoice.currency} strong className="text-lg" />
      </div>
      <Notice tone="caution" live="polite">
        {balanceMoved
          ? `The balance changed since you opened this; it's now ${formatMoney(invoice.balance, invoice.currency)}.`
          : null}
      </Notice>
      <FormError message={topError} />
      {blocked ? (
        <>
          <Notice tone="info" title={blocked}>
            Nothing more can be taken on it.
          </Notice>
          <div className="flex justify-end">
            <Button onClick={onCancel}>Close</Button>
          </div>
        </>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={`Amount (${invoice.currency})`}
              htmlFor="pay-amount"
              error={errors.amount?.message}
              hint="At most what's still owed."
              required
            >
              <Input
                {...fieldAria("pay-amount", errors.amount?.message, true)}
                inputMode="decimal"
                autoComplete="off"
                className="tabular"
                autoFocus
                {...register("amount")}
              />
            </Field>
            <Field label="Method" htmlFor="pay-method" error={errors.method?.message} required>
              <Select {...fieldAria("pay-method", errors.method?.message)} {...register("method")}>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </Select>
            </Field>
            {method === "cash" && (
              <Field
                label="Cash handed over"
                htmlFor="pay-handed"
                hint="Not saved. Works out the change."
                optional
                className="sm:col-span-2"
              >
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <Input
                    {...fieldAria("pay-handed", undefined, true)}
                    inputMode="decimal"
                    autoComplete="off"
                    className="w-40 tabular"
                    value={handedOver}
                    onChange={(e) => setHandedOver(e.target.value)}
                  />
                  <p role="status" className="text-sm text-ink">
                    {change !== null && (
                      <>
                        Change to give: <MoneyText amount={change} currency={invoice.currency} strong />
                      </>
                    )}
                  </p>
                </div>
              </Field>
            )}
            <Field
              label="Reference"
              htmlFor="pay-reference"
              error={errors.reference?.message}
              hint="Card slip or transaction number."
              optional
              className="sm:col-span-2"
            >
              <Input
                {...fieldAria("pay-reference", errors.reference?.message, true)}
                maxLength={100}
                autoComplete="off"
                {...register("reference")}
              />
            </Field>
          </div>
          <div className="flex flex-wrap justify-end gap-2 border-t border-rule pt-3">
            <Button variant="ghost" onClick={onCancel} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={isSubmitting}>
              {amount ? `Take ${formatMoney(amount, invoice.currency)}` : "Take payment"}
            </Button>
          </div>
        </>
      )}
    </form>
  );
}

function UnconfirmedStage({
  invoice,
  known,
  reloaded,
  reloading,
  reloadError,
  onReload,
  onAgain,
  onClose,
}: {
  invoice: BillingInvoice;
  known: string[];
  reloaded: boolean;
  reloading: boolean;
  reloadError: unknown;
  onReload: () => void;
  onAgain: () => void;
  onClose: () => void;
}) {
  const recent = (invoice.payments ?? []).filter((p) => !known.includes(p.id));
  return (
    <UnconfirmedWrite
      title="We couldn't confirm the payment"
      reloadError={reloadError}
      checking={!reloaded}
      checkingLabel="Reloading the invoice"
      onReload={onReload}
      reloading={reloading}
      record={
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-md bg-paper px-3 py-2">
            <span className="text-sm text-ink-2">Still owed now</span>
            <MoneyText amount={invoice.balance} currency={invoice.currency} strong className="text-lg" />
          </div>
          {recent.length > 0 ? (
            <div>
              <p className="mb-1 text-sm font-semibold">New on the invoice since you pressed Take payment</p>
              <ul className="divide-y divide-rule text-sm">
                {recent.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-2 py-1.5">
                    <Link href={`/billing/payments/${p.id}`} className="hover:underline">
                      <Ident>{p.receipt_number}</Ident>
                    </Link>
                    <span className="text-ink-2">
                      {paymentMethodLabel[p.method]} · <DateTimeText iso={p.received_at} mode="time" /> · {personName(p.received_by)}
                    </span>
                    <MoneyText amount={p.amount} currency={invoice.currency} strong />
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-sm text-ink-2">
                If one of these is the payment you just took, it was recorded. Open it to print the receipt.
              </p>
            </div>
          ) : (
            <p className="text-sm text-ink-2">
              No new payment is recorded on this invoice. If the money is still owed, you can take the payment again.
            </p>
          )}
        </>
      }
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          {reloaded && !reloadError && invoice.status !== "void" && toCents(invoice.balance) > 0n && (
            <Button onClick={onAgain}>{recent.length > 0 ? "Take another payment" : "Take the payment again"}</Button>
          )}
        </>
      }
    >
      The connection dropped before the server answered, so it may or may not have been recorded. Don&apos;t take it again
      until you&apos;ve checked the invoice below.
    </UnconfirmedWrite>
  );
}

function ReceiptStage({ receipt, invoice, onClose }: { receipt: PaymentReceipt; invoice: BillingInvoice; onClose: () => void }) {
  return (
    <div className="space-y-4">
      <div className="rounded-md border border-rule px-4 py-3">
        <PaymentReceiptDocument data={receiptData(receipt)} patient={invoice.patient} />
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-rule pt-3">
        <Link href={`/billing/payments/${receipt.payment.id}`} className="mr-auto self-center text-sm text-ink-2 hover:text-ink hover:underline">
          Open the payment
        </Link>
        <Button icon={<Printer className="size-4" />} onClick={printNow}>
          Print receipt
        </Button>
        <Button variant="primary" onClick={onClose} autoFocus>
          Done
        </Button>
      </div>
    </div>
  );
}
