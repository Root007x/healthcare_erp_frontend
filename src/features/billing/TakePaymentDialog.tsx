"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { Invoice, PaymentReceipt } from "@/api/types";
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
  TextLink,
  fieldAria,
} from "@/components/ui";
import { applyServerErrors, preventEnterSubmit } from "@/lib/forms";
import { paymentMethodLabel } from "@/lib/labels";
import { formatMoney, normaliseAmount, toCents } from "@/lib/money";
import { invalidateAfterMoney, useInvoice } from "./api";
import { METHOD_VALUES, PAYMENT_METHODS, changeDue, moneyField, positiveAmount } from "@/lib/moneyFields";
import { PrintSheet, ReceiptPaper, printNow } from "./print";
import { PdfButton } from "@/components/print/PdfButton";
import { PaymentReceiptDocument, personName, receiptData } from "./receipts";
import { UnconfirmedWrite } from "./UnconfirmedWrite";
import { CashShiftNotice } from "@/features/cash-shifts/MyShift";
import Box from "@mui/material/Box";

const paymentSchema = z.object({
  amount: moneyField({ positive: true, required: true }),
  method: z.enum(METHOD_VALUES, { message: "Choose how they paid." }),
  reference: z.string().trim().max(100, "Keep the reference under 100 characters."),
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
    stage.kind === "receipt"
      ? "Payment taken"
      : stage.kind === "unconfirmed"
        ? "Check before taking it again"
        : "Take payment";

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
  invoice: Invoice;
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
    if (balanceMoved)
      setValue("amount", toCents(invoice.balance) > 0n ? invoice.balance : "", { shouldValidate: true });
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
    <Box
      component="form"
      onSubmit={handleSubmit(submit)}
      onKeyDown={preventEnterSubmit}
      noValidate
      sx={{ "& > :not(:last-child)": { mb: 2 } }}
    >
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: 1,
          borderRadius: "4px",
          bgcolor: "background.default",
          px: 1.5,
          py: 1,
        }}
      >
        <Box component="span" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
          Still owed
        </Box>
        <MoneyText
          amount={invoice.balance}
          currency={invoice.currency}
          owed
          sx={{ typography: "h2" }}
        />
      </Box>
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
          <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
            <Button onClick={onCancel}>Close</Button>
          </Box>
        </>
      ) : (
        <>
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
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
                sx={{ fontVariantNumeric: "tabular-nums" }}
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
              <Box sx={{ gridColumn: { sm: "span 2 / span 2" } }}>
                <CashShiftNotice direction="in" />
              </Box>
            )}
            {method === "cash" && (
              <Field
                label="Cash handed over"
                htmlFor="pay-handed"
                hint="Not saved. Works out the change."
                optional
                sx={{ gridColumn: { sm: "span 2 / span 2" } }}
              >
                <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 2, rowGap: 1 }}>
                  <Input
                    {...fieldAria("pay-handed", undefined, true)}
                    inputMode="decimal"
                    autoComplete="off"
                    sx={{ width: "160px", fontVariantNumeric: "tabular-nums" }}
                    value={handedOver}
                    onChange={(e) => setHandedOver(e.target.value)}
                  />
                  <Box
                    component="p"
                    role="status"
                    sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.primary" }}
                  >
                    {change !== null && (
                      <>
                        Change to give: <MoneyText amount={change} currency={invoice.currency} strong />
                      </>
                    )}
                  </Box>
                </Box>
              </Field>
            )}
            <Field
              label="Reference"
              htmlFor="pay-reference"
              error={errors.reference?.message}
              hint="Card slip or transaction number."
              optional
              sx={{ gridColumn: { sm: "span 2 / span 2" } }}
            >
              <Input
                {...fieldAria("pay-reference", errors.reference?.message, true)}
                maxLength={100}
                autoComplete="off"
                {...register("reference")}
              />
            </Field>
          </Box>
          <Box
            sx={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "flex-end",
              gap: 1,
              borderTop: 1,
              borderColor: "divider",
              pt: 1.5,
            }}
          >
            <Button variant="ghost" onClick={onCancel} disabled={isSubmitting}>
              Go back
            </Button>
            <Button type="submit" variant="primary" loading={isSubmitting}>
              {amount ? `Take ${formatMoney(amount, invoice.currency)}` : "Take payment"}
            </Button>
          </Box>
        </>
      )}
    </Box>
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
  invoice: Invoice;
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
          <Box
            sx={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "baseline",
              justifyContent: "space-between",
              gap: 1,
              borderRadius: "4px",
              bgcolor: "background.default",
              px: 1.5,
              py: 1,
            }}
          >
            <Box component="span" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
              Still owed now
            </Box>
            <MoneyText
              amount={invoice.balance}
              currency={invoice.currency}
              owed
              sx={{ typography: "h2" }}
            />
          </Box>
          {recent.length > 0 ? (
            <div>
              <Box component="p" sx={{ mb: 0.5, fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500 }}>
                New on the invoice since you pressed Take payment
              </Box>
              <Box
                component="ul"
                sx={{
                  "& > :not(:last-child)": { borderBottom: 1, borderColor: "divider" },
                  fontSize: "0.875rem",
                  lineHeight: "1.3rem",
                }}
              >
                {recent.map((p) => (
                  <Box
                    component="li"
                    key={p.id}
                    sx={{
                      display: "flex",
                      flexWrap: "wrap",
                      alignItems: "baseline",
                      justifyContent: "space-between",
                      gap: 1,
                      py: 0.75,
                    }}
                  >
                    <Box
                      component={Link}
                      href={`/billing/payments/${p.id}`}
                      sx={{ "&:hover": { textDecoration: "underline" } }}
                    >
                      <Ident>{p.receipt_number}</Ident>
                    </Box>
                    <Box component="span" sx={{ color: "text.secondary" }}>
                      {paymentMethodLabel[p.method]} · <DateTimeText iso={p.received_at} mode="time" /> ·{" "}
                      {personName(p.received_by)}
                    </Box>
                    <MoneyText amount={p.amount} currency={invoice.currency} strong />
                  </Box>
                ))}
              </Box>
              <Box component="p" sx={{ mt: 1, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
                If one of these is the payment you just took, it was recorded. Open it to print the receipt.
              </Box>
            </div>
          ) : (
            <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
              No new payment is recorded on this invoice. If the money is still owed, you can take the payment again.
            </Box>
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

function ReceiptStage({
  receipt,
  invoice,
  onClose,
}: {
  receipt: PaymentReceipt;
  invoice: Invoice;
  onClose: () => void;
}) {
  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
      <Box sx={{ borderRadius: "4px", border: 1, borderColor: "divider", px: 2, py: 1.5 }}>
        <PaymentReceiptDocument data={receiptData(receipt)} patient={invoice.patient} />
      </Box>
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "flex-end",
          gap: 1,
          borderTop: 1,
          borderColor: "divider",
          pt: 1.5,
        }}
      >
        <TextLink
          href={`/billing/payments/${receipt.payment.id}`}
          sx={{ mr: "auto", alignSelf: "center", fontSize: "0.875rem", lineHeight: "1.3rem" }}
        >
          Open the payment
        </TextLink>
        <Button variant="ghost" onClick={printNow}>
          Print slip
        </Button>
        <PdfButton
          path={`/payments/${receipt.payment.id}/pdf`}
          filename={`receipt-${receipt.payment.receipt_number}.pdf`}
        >
          Print receipt
        </PdfButton>
        <Button variant="primary" onClick={onClose} autoFocus>
          Done
        </Button>
      </Box>
    </Box>
  );
}
