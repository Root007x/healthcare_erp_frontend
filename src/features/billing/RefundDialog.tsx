"use client";

import { useState, type ReactNode } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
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
import { METHOD_VALUES, PAYMENT_METHODS, formMethod, moneyField, positiveAmount } from "@/lib/moneyFields";
import { PrintSheet, ReceiptPaper, printNow } from "./print";
import { RefundReceiptDocument } from "./receipts";
import { UnconfirmedWrite } from "./UnconfirmedWrite";
import { CashShiftNotice } from "@/features/cash-shifts/MyShift";
import Box from "@mui/material/Box";
import PrintRounded from "@mui/icons-material/PrintRounded";

const refundSchema = z.object({
  amount: moneyField({ positive: true, required: true }),
  method: z.enum(METHOD_VALUES, { message: "Choose how the money goes back." }),
  reason: z.string().trim().min(3, "Give a reason of at least 3 characters.").max(500, "Keep it under 500 characters."),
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
    defaultValues: { amount: payment.refundable, method: formMethod(payment.method), reason: "" },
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
    stage.kind === "receipt"
      ? "Payment refunded"
      : stage.kind === "unconfirmed"
        ? "Check before refunding again"
        : "Refund payment";
  const recent = stage.kind === "unconfirmed" ? payment.refunds.filter((r) => !stage.known.includes(r.number)) : [];
  const reloaded = stage.kind === "unconfirmed" && stage.reloaded;
  const reloadError = reloaded ? null : live.error;

  let body: ReactNode;
  if (stage.kind === "receipt") {
    body = (
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <Box sx={{ borderRadius: "4px", border: 1, borderColor: "divider", px: 2, py: 1.5 }}>
          <RefundReceiptDocument receipt={stage.receipt} patient={patient} />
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
          <Button icon={<PrintRounded sx={{ fontSize: 16 }} />} onClick={printNow}>
            Print refund receipt
          </Button>
          <Button variant="primary" onClick={onClose} autoFocus>
            Done
          </Button>
        </Box>
      </Box>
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
                Can still be refunded
              </Box>
              <MoneyText
                amount={payment.refundable}
                currency={currency}
                sx={{ typography: "h2" }}
              />
            </Box>
            {recent.length > 0 ? (
              <div>
                <Box component="p" sx={{ mb: 0.5, fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500 }}>
                  New on this payment since you pressed Refund
                </Box>
                <Box
                  component="ul"
                  sx={{
                    "& > :not(:last-child)": { borderBottom: 1, borderColor: "divider" },
                    fontSize: "0.875rem",
                    lineHeight: "1.3rem",
                  }}
                >
                  {recent.map((r) => (
                    <Box
                      component="li"
                      key={r.number}
                      sx={{
                        display: "flex",
                        flexWrap: "wrap",
                        alignItems: "baseline",
                        justifyContent: "space-between",
                        gap: 1,
                        py: 0.75,
                      }}
                    >
                      <Ident>{r.number}</Ident>
                      <Box component="span" sx={{ color: "text.secondary" }}>
                        {paymentMethodLabel[r.method]} · <DateTimeText iso={r.refunded_at} mode="time" />
                      </Box>
                      <MoneyText amount={r.amount} currency={currency} strong />
                    </Box>
                  ))}
                </Box>
                <Box component="p" sx={{ mt: 1, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
                  If one of these is the refund you just made, it was recorded.
                </Box>
              </div>
            ) : (
              <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
                No new refund is recorded on this payment. You can refund it again if it&apos;s still needed.
              </Box>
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
                  reset({ amount: payment.refundable, method: formMethod(payment.method), reason: "" });
                  setStage({ kind: "form" });
                }}
              >
                {recent.length > 0 ? "Make another refund" : "Refund it again"}
              </Button>
            )}
          </>
        }
      >
        The connection dropped before the server answered, so it may or may not have been recorded. Don&apos;t refund
        again until you&apos;ve checked the refunds below.
      </UnconfirmedWrite>
    );
  } else {
    body = (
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
            Can still be refunded
          </Box>
          <MoneyText
            amount={payment.refundable}
            currency={currency}
            sx={{ typography: "h2" }}
          />
        </Box>
        <FormError message={topError} />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
          <Field label={`Amount (${currency})`} htmlFor="refund-amount" error={errors.amount?.message} required>
            <Input
              {...fieldAria("refund-amount", errors.amount?.message)}
              inputMode="decimal"
              autoComplete="off"
              sx={{ fontVariantNumeric: "tabular-nums" }}
              autoFocus
              {...register("amount")}
            />
          </Field>
          {/* A payment from a stay's deposit goes back to the deposit: no method to choose, no cash moves. */}
          {payment.method === "deposit" ? (
            <Box sx={{ alignSelf: "end", pb: 1, typography: "body2" }}>
              Goes back to the stay&apos;s deposit, not to the patient.
            </Box>
          ) : (
            <Field label="Method" htmlFor="refund-method" error={errors.method?.message} required>
              <Select {...fieldAria("refund-method", errors.method?.message)} {...register("method")}>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {method === "cash" && payment.method !== "deposit" && (
            <Box sx={{ gridColumn: { sm: "span 2 / span 2" } }}>
              <CashShiftNotice direction="out" />
            </Box>
          )}
          <Field
            label="Reason"
            htmlFor="refund-reason"
            error={errors.reason?.message}
            required
            sx={{ gridColumn: { sm: "span 2 / span 2" } }}
          >
            <Textarea
              {...fieldAria("refund-reason", errors.reason?.message)}
              rows={3}
              maxLength={500}
              {...register("reason")}
            />
          </Field>
        </Box>
        <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.primary" }}>
          {amount && toCents(amount) <= toCents(payment.refundable) ? (
            <>
              <MoneyText amount={amount} currency={currency} strong /> goes back to{" "}
              {payment.method === "deposit" ? (
                "the stay's deposit"
              ) : patient ? (
                <>
                  {patient.full_name} (<Ident>{patient.patient_number}</Ident>)
                </>
              ) : (
                "the patient"
              )}
              {payment.method !== "deposit" && ` by ${paymentMethodLabel[method]?.toLowerCase() ?? "the chosen method"}`}.
              {invoiceNumber ? (
                <>
                  {" "}
                  Invoice <Ident>{invoiceNumber}</Ident> will then have{" "}
                  <MoneyText amount={amount} currency={currency} /> more owed. If they were charged too much, lower the bill
                  with a credit note instead.
                </>
              ) : null}{" "}
              This can&apos;t be undone.
            </>
          ) : null}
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
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Go back
          </Button>
          <Button type="submit" variant="danger" loading={isSubmitting}>
            {amount ? `Refund ${formatMoney(amount, currency)}` : "Refund payment"}
          </Button>
        </Box>
      </Box>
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
