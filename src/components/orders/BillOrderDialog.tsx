"use client";

import { useState } from "react";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { OrderInvoice } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Button, Dialog, Field, FormError, Input, Notice, Textarea } from "@/components/ui";
import { normaliseAmount, toCents } from "@/lib/money";
import Box from "@mui/material/Box";

/**
 * Bill a lab or imaging order as one invoice (guide 3.16 step 2, `billing:collect`):
 * every test or exam not cancelled, each at its price-list entry's current price. The
 * lab can take samples (imaging do exams) once it is billed; payment can come later.
 * A lost connection reloads the order instead of billing again.
 */
export function BillOrderDialog({
  path,
  number,
  what,
  onDone,
  onLost,
  onClose,
}: {
  /** `/lab-orders/{id}` or `/imaging-orders/{id}`. */
  path: string;
  number: string;
  /** "tests" or "exams". */
  what: string;
  onDone: (invoice: OrderInvoice | null) => void;
  onLost: () => void;
  onClose: () => void;
}) {
  const { can } = useAuth();
  const mayDiscount = can("billing:discount");
  const [discount, setDiscount] = useState("");
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const amount = discount.trim() ? normaliseAmount(discount) : "0.00";
  const problems = {
    discount: amount === null ? "An amount like 100 or 100.50." : undefined,
    reason: amount && toCents(amount) > 0n && reason.trim().length < 3 ? "A discount needs a reason (at least 3 characters)." : reason.trim().length > 500 ? "At most 500 characters." : undefined,
  };

  const submit = async () => {
    setTouched(true);
    if (Object.values(problems).some(Boolean)) return;
    const body = amount && toCents(amount) > 0n ? { discount_amount: amount, discount_reason: reason.trim() } : {};
    setBusy(true);
    setError(null);
    try {
      const order = await api.post<{ invoice: OrderInvoice | null }>(`${path}/invoice`, body);
      toast.success(`${number} billed${order.invoice ? ` on ${order.invoice.number}` : ""}`, {
        description: "Take the payment on the invoice; it can also come later.",
      });
      onDone(order.invoice);
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        onLost();
        onClose();
      } else setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      dismissable={!busy}
      title={`Bill ${number}`}
      description={`One invoice for the ${what} not cancelled, each at today's price-list price.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={busy}>
            Issue the bill
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} />
        {mayDiscount ? (
          <>
            <Field label="Discount" htmlFor="bill-discount" optional error={touched ? problems.discount : undefined}>
              <Input id="bill-discount" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0.00" />
            </Field>
            {amount && toCents(amount) > 0n && (
              <Field label="Why the discount" htmlFor="bill-reason" required error={touched ? problems.reason : undefined}>
                <Textarea id="bill-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
            )}
          </>
        ) : (
          <Notice tone="info">Billed at full price: this account can&apos;t give discounts. One can be given later as a credit note.</Notice>
        )}
      </Box>
    </Dialog>
  );
}
