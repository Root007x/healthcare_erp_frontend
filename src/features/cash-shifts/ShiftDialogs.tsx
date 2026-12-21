"use client";

import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import { cashShiftKeys, invalidateCashShifts } from "@/api/cashShifts";
import type { CashShift } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  Dialog,
  Field,
  FormError,
  Input,
  KeyValues,
  MoneyText,
  Notice,
  TextLink,
  Textarea,
  fieldAria,
} from "@/components/ui";
import { config } from "@/config";
import { preventEnterSubmit, serverFormError } from "@/lib/forms";
import { fromCents, normaliseAmount, toCents } from "@/lib/money";
import { moneyField } from "@/lib/moneyFields";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";

const mine = (shift: CashShift, userId: string | undefined) => shift.cashier.id === userId;
const cashierName = (shift: CashShift) => shift.cashier.full_name || shift.cashier.email || "the cashier";

/* ------------------------------------------------------------------ open */

const openSchema = z.object({ opening_float: moneyField({ required: true }) });
type OpenInput = z.input<typeof openSchema>;

/**
 * Start of the day (guide 3.9): count the drawer, then `POST /cash-shifts`. Opening twice
 * is harmless (`409`, with the open shift's number), so a lost response just reloads.
 */
export function OpenShiftDialog({
  open,
  onClose,
  onOpened,
}: {
  open: boolean;
  onClose: () => void;
  onOpened?: (shift: CashShift) => void;
}) {
  const qc = useQueryClient();
  const [top, setTop] = useState<unknown>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<OpenInput>({ resolver: zodResolver(openSchema), defaultValues: { opening_float: "" } });

  const close = () => {
    reset();
    setTop(null);
    onClose();
  };

  const submit = async (v: OpenInput) => {
    setTop(null);
    try {
      const shift = await api.post<CashShift>("/cash-shifts", { opening_float: normaliseAmount(v.opening_float) });
      qc.setQueryData(cashShiftKeys.mine, shift);
      invalidateCashShifts(qc);
      toast.success(`Cash shift ${shift.number} open`);
      reset();
      onOpened?.(shift);
      onClose();
    } catch (err) {
      // Already open (409) or lost on the way: the drawer as it is now.
      invalidateCashShifts(qc);
      setTop(serverFormError(err, setError, ["opening_float"]));
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && close()}
      title="Open a cash shift"
      description="Your drawer for the day: every cash payment and cash refund you make goes into it."
      size="sm"
      dismissable={!isSubmitting}
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form="open-shift" variant="primary" loading={isSubmitting}>
            Open shift
          </Button>
        </>
      }
    >
      <Stack component="form" id="open-shift" onSubmit={handleSubmit(submit)} noValidate spacing={2}>
        <FormError error={top} />
        <Field
          label={`Cash in the drawer now (${config.currency})`}
          htmlFor="opening-float"
          hint="Count it first. 0 if the drawer is empty."
          error={errors.opening_float?.message}
          required
        >
          <Input
            {...fieldAria("opening-float", errors.opening_float?.message, true)}
            inputMode="decimal"
            autoComplete="off"
            autoFocus
            sx={{ width: "200px", fontVariantNumeric: "tabular-nums" }}
            {...register("opening_float")}
          />
        </Field>
      </Stack>
    </Dialog>
  );
}

/* ----------------------------------------------------------------- close */

const closeSchema = z.object({
  counted: moneyField({ required: true }),
  reason: z.string().trim().max(500, "Keep it under 500 characters."),
});
type CloseInput = z.input<typeof closeSchema>;

/**
 * End of the day (guide 3.9): count the drawer and `POST /cash-shifts/{id}/close`. A count
 * that doesn't match what the drawer should hold needs a reason. A manager closes the
 * shift of a cashier who left, counting that drawer.
 */
export function CloseShiftDialog({
  shift,
  onClose,
  onClosed,
}: {
  shift: CashShift | null;
  onClose: () => void;
  onClosed?: (shift: CashShift) => void;
}) {
  return shift ? <CloseShiftForm shift={shift} onClose={onClose} onClosed={onClosed} /> : null;
}

function CloseShiftForm({
  shift: opened,
  onClose,
  onClosed,
}: {
  shift: CashShift;
  onClose: () => void;
  onClosed?: (shift: CashShift) => void;
}) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [shift, setShift] = useState(opened);
  const [top, setTop] = useState<unknown>(null);
  const [closed, setClosed] = useState<CashShift | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<CloseInput>({ resolver: zodResolver(closeSchema), defaultValues: { counted: "", reason: "" } });
  const counted = normaliseAmount(useWatch({ control, name: "counted" }) ?? "");
  const off = counted === null ? null : toCents(counted) - toCents(shift.expected);
  const own = mine(shift, user?.id);

  // The figures as the server has them now: cash may have moved since the dialog opened.
  const reload = async () => {
    try {
      const fresh = await qc.fetchQuery({
        queryKey: cashShiftKeys.detail(shift.id),
        queryFn: () => api.get<CashShift>(`/cash-shifts/${shift.id}`),
        staleTime: 0,
      });
      setShift(fresh);
    } catch {
      /* keep what we have; the error above says what went wrong */
    }
  };

  const submit = async (v: CloseInput) => {
    setTop(null);
    const reason = v.reason.trim();
    if (off !== null && off !== 0n && reason.length < 3) {
      setError("reason", { type: "required", message: "The count is off: say why (at least 3 characters)." });
      return;
    }
    try {
      const done = await api.post<CashShift>(`/cash-shifts/${shift.id}/close`, {
        counted: normaliseAmount(v.counted),
        reason: reason || undefined,
      });
      invalidateCashShifts(qc);
      if (own) qc.setQueryData(cashShiftKeys.mine, null);
      toast.success(`Cash shift ${done.number} closed`);
      setClosed(done);
      onClosed?.(done);
    } catch (err) {
      // A count off by a different amount than shown, or already closed: reload, show it.
      invalidateCashShifts(qc);
      void reload();
      if (isApiError(err) && err.networkError) {
        setTop(new Error("The connection dropped. The shift was reloaded: if it shows as closed, it went through."));
        return;
      }
      setTop(serverFormError(err, setError, ["counted", "reason"]));
    }
  };

  if (closed) {
    return (
      <Dialog open onOpenChange={() => onClose()} title={`Shift ${closed.number} closed`} size="sm">
        <Stack spacing={2}>
          <KeyValues
            items={[
              { label: "Should have held", value: <MoneyText amount={closed.expected} /> },
              { label: "Counted", value: <MoneyText amount={closed.counted} /> },
              { label: "Difference", value: <Difference amount={closed.difference} /> },
              { label: "Reason", value: closed.reason },
            ]}
          />
          <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: 1 }}>
            <TextLink href={`/billing/shifts/${closed.id}`} sx={{ mr: "auto", typography: "body2" }}>
              Open the close-out sheet
            </TextLink>
            <Button variant="primary" onClick={onClose} autoFocus>
              Done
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
      title={own ? `Close cash shift ${shift.number}` : `Close ${cashierName(shift)}'s shift ${shift.number}`}
      description={
        own
          ? "Count the cash in your drawer. A closed shift can't take more cash or change."
          : "For a cashier who left without closing: count the cash in their drawer. It is recorded as an alert in the audit log."
      }
      size="sm"
      dismissable={!isSubmitting}
      confirmDiscard={isDirty}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form="close-shift" variant="primary" loading={isSubmitting}>
            Close shift
          </Button>
        </>
      }
    >
      <Stack component="form" id="close-shift" onSubmit={handleSubmit(submit)} onKeyDown={preventEnterSubmit} noValidate spacing={2}>
        <KeyValues
          columns={2}
          items={[
            { label: "Opening float", value: <MoneyText amount={shift.opening_float} /> },
            { label: "Cash in", value: <MoneyText amount={shift.cash_in} /> },
            { label: "Cash out", value: <MoneyText amount={shift.cash_out} /> },
            { label: "Should hold now", value: <MoneyText amount={shift.expected} strong /> },
          ]}
        />
        <FormError error={top} />
        <Field
          label={`Cash counted (${config.currency})`}
          htmlFor="shift-counted"
          error={errors.counted?.message}
          required
        >
          <Input
            {...fieldAria("shift-counted", errors.counted?.message, true)}
            inputMode="decimal"
            autoComplete="off"
            autoFocus
            sx={{ width: "200px", fontVariantNumeric: "tabular-nums" }}
            {...register("counted")}
          />
        </Field>
        <Notice tone={off !== null && off !== 0n ? "caution" : "info"} live="polite">
          {off === null ? null : off === 0n ? (
            "The count matches."
          ) : (
            <>
              The count is <MoneyText amount={fromCents(off < 0n ? -off : off)} strong /> {off < 0n ? "short" : "over"}. Say
              why below.
            </>
          )}
        </Notice>
        {off !== null && off !== 0n && (
          <Field label="Why the count is off" htmlFor="shift-reason" error={errors.reason?.message} required>
            <Textarea
              {...fieldAria("shift-reason", errors.reason?.message, true)}
              rows={2}
              maxLength={500}
              {...register("reason")}
            />
          </Field>
        )}
      </Stack>
    </Dialog>
  );
}

/** A count's difference: signed, red when short. */
export function Difference({ amount }: { amount: string | null }) {
  if (amount === null) return <MoneyText amount={null} />;
  // Over shows a plus; short is negative, and MoneyText shows it red.
  return <MoneyText amount={amount} sx={toCents(amount) > 0n ? { "&::before": { content: '"+"' } } : undefined} />;
}
