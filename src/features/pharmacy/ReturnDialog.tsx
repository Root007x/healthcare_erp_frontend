"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { isApiError } from "@/api/client";
import type { Dispensation, Invoice, MedicineReturn, PaymentMethod } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  Checkbox,
  Dialog,
  FormError,
  Ident,
  Input,
  MoneyText,
  Notice,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Textarea,
  Field,
  fieldAria,
} from "@/components/ui";
import { config } from "@/config";
import { useInvoice } from "@/features/billing/api";
import { CashShiftNotice } from "@/features/cash-shifts/MyShift";
import { paymentMethodLabel } from "@/lib/labels";
import { fromCents, toCents } from "@/lib/money";
import { PAYMENT_METHODS } from "@/lib/moneyFields";
import { invalidateAfterHandover, pharmacyKeys, returnMedicines } from "./api";
import { MedicineName, qty } from "./shared";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";

/**
 * Taking medicines back from one handover (guide 3.10, `pharmacy:dispense`). Lines that
 * can't be resold are written off in the same step (`pharmacy:manage`). The bill drops by
 * the billed price; if the patient had paid more than that leaves, the difference goes
 * back at once, which needs `billing:refund`. With `billing:read` the dialog says all of
 * this before sending; without it, the server's answer says it.
 */
export function ReturnDialog({ handover, onClose }: { handover: Dispensation | null; onClose: () => void }) {
  return handover ? <ReturnForm d={handover} onClose={onClose} /> : null;
}

/** Why nothing on this invoice can come back, from what the screen can see. */
function blockedBy(inv: Invoice): string | null {
  if (toCents(inv.discount_amount) > 0n) return "Returns aren't possible on a discounted invoice.";
  if (toCents(inv.credited) > 0n) return "A credit note lowered this invoice: it has to be cancelled before medicines come back.";
  if (toCents(inv.covered) > 0n) return "An insurer or company covers part of this invoice: the claim has to be handed back first.";
  return null;
}

function ReturnForm({ d, onClose }: { d: Dispensation; onClose: () => void }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const canWriteOff = can("pharmacy:manage");
  const canRefund = can("billing:refund");
  const invoiceQuery = useInvoice(d.invoice.id, { enabled: can("billing:read") });
  const inv = invoiceQuery.data ?? null;

  const open = d.items.filter((l) => l.quantity - l.returned > 0);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [unusable, setUnusable] = useState<Record<string, boolean>>({});
  const [reason, setReason] = useState("");
  const [method, setMethod] = useState<PaymentMethod | "">("");
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [top, setTop] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState(false);
  const [done, setDone] = useState<MedicineReturn | null>(null);

  const wanted = open
    .map((l) => ({ line: l, n: Number(counts[l.id] ?? "") }))
    .filter((x) => Number.isInteger(x.n) && x.n > 0);
  // The price the invoice charged for each medicine (not today's), when the invoice is visible.
  const priceOf = (medicineId: string) => inv?.items.find((i) => i.medicine_id === medicineId)?.unit_price ?? null;
  const amount = inv
    ? wanted.reduce((s, x) => s + toCents(priceOf(x.line.medicine.id) ?? "0") * BigInt(x.n), 0n)
    : null;
  const back = inv && amount !== null && amount > toCents(inv.balance) ? amount - toCents(inv.balance) : 0n;
  const blocked = inv ? blockedBy(inv) : null;
  const dirty = wanted.length > 0 || reason.trim() !== "";

  const submit = async () => {
    setTop(null);
    const p: Record<string, string> = {};
    for (const l of open) {
      const raw = (counts[l.id] ?? "").trim();
      if (!raw) continue;
      const n = Number(raw);
      const left = l.quantity - l.returned;
      if (!Number.isInteger(n) || n < 0) p[l.id] = "Whole units, 0 or more.";
      else if (n > left) p[l.id] = `At most ${qty(left)} can come back.`;
    }
    if (Object.keys(p).length === 0 && wanted.length === 0) p.lines = "Enter how many units of at least one line come back.";
    const r = reason.trim();
    if (r.length < 3) p.reason = "Give a reason of at least 3 characters.";
    else if (r.length > 500) p.reason = "Keep it under 500 characters.";
    if (back > 0n && !method) p.method = "Choose how the money goes back.";
    setProblems(p);
    if (Object.keys(p).length) return;

    setBusy(true);
    try {
      const result = await returnMedicines(d.id, {
        items: wanted.map((x) => ({
          dispensation_item_id: x.line.id,
          quantity: x.n,
          resellable: !(canWriteOff && unusable[x.line.id]),
        })),
        reason: r,
        // Only used, and then needed, when money goes back.
        refund_method: method || undefined,
      });
      invalidateAfterHandover(qc);
      toast.success(`Return ${result.number} recorded`);
      setDone(result);
    } catch (err) {
      invalidateAfterHandover(qc);
      // A return moves stock and money: never resent blindly (guide 9.3).
      if (isApiError(err) && err.networkError) {
        void qc.invalidateQueries({ queryKey: pharmacyKeys.handover(d.id) });
        setLost(true);
      } else setTop(err);
    } finally {
      setBusy(false);
    }
  };

  if (lost) {
    return (
      <Dialog open onOpenChange={() => onClose()} title="Check before trying again" size="sm">
        <Stack spacing={2}>
          <Notice tone="caution" live="assertive" title="We couldn't confirm the return">
            The connection dropped before the server answered, so the medicines may or may not have been taken back.
            Close this and look at the handover&apos;s returns before recording it again.
          </Notice>
          <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
            <Button variant="primary" onClick={onClose} autoFocus>
              Check the handover
            </Button>
          </Box>
        </Stack>
      </Dialog>
    );
  }

  if (done) {
    return (
      <Dialog open onOpenChange={() => onClose()} title={`Return ${done.number} recorded`} size="sm">
        <Stack spacing={2}>
          <Box component="p" sx={{ m: 0, typography: "body2" }}>
            <MoneyText amount={done.amount} currency={config.currency} strong /> came off invoice{" "}
            <Ident>{done.invoice.number}</Ident>.{" "}
            {done.invoice_balance !== null &&
              (toCents(done.invoice_balance) > 0n ? (
                <>
                  Still owed: <MoneyText amount={done.invoice_balance} currency={config.currency} strong />.
                </>
              ) : (
                "Nothing more is owed on it."
              ))}
          </Box>
          {done.refunds && done.refunds.length > 0 && (
            <Notice tone="calm" title="Money given back">
              {done.refunds.map((r) => (
                <Box component="p" key={r.number} sx={{ m: 0 }}>
                  <Ident>{r.number}</Ident> <MoneyText amount={r.amount} currency={config.currency} strong /> by{" "}
                  {paymentMethodLabel[r.method].toLowerCase()}
                </Box>
              ))}
            </Notice>
          )}
          {done.items.some((l) => !l.resellable) && (
            <Box component="p" sx={{ m: 0, typography: "body2", color: "text.secondary" }}>
              Units that can&apos;t be resold went back into their batch and were written off at once.
            </Box>
          )}
          <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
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
      title="Take medicines back"
      description="Units go back into the batch they came from, and the bill drops by what they were billed at."
      size="lg"
      dismissable={!busy}
      confirmDiscard={dirty}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={busy}
            onClick={submit}
            disabledReason={
              blocked ??
              (back > 0n && !canRefund
                ? "Money would go back to the patient, which needs refund permission."
                : null)
            }
          >
            Record the return
          </Button>
        </>
      }
    >
      <Stack spacing={2}>
        <FormError error={top} />
        {blocked && <Notice tone="caution" title="These medicines can't come back now">{blocked}</Notice>}
        <Table label="Lines handed over">
          <THead>
            <tr>
              <TH>Medicine</TH>
              <TH>Batch</TH>
              <TH align="right">Handed over</TH>
              <TH align="right">Back already</TH>
              <TH>Coming back</TH>
            </tr>
          </THead>
          <TBody>
            {open.map((l) => {
              const left = l.quantity - l.returned;
              const id = `rt-${l.id}`;
              // Two lines can be the same medicine from two batches: the batch tells them apart.
              const name = `${[l.medicine.name, l.medicine.strength].filter(Boolean).join(" ")}, batch ${l.batch_number}`;
              return (
                <TR key={l.id}>
                  <TD>
                    <MedicineName medicine={l.medicine} generic={false} />
                    {inv && priceOf(l.medicine.id) && (
                      <Box sx={{ typography: "caption", color: "text.muted" }}>
                        billed at <MoneyText amount={priceOf(l.medicine.id)!} currency={inv.currency} /> each
                      </Box>
                    )}
                  </TD>
                  <TD>
                    <Ident>{l.batch_number}</Ident>
                  </TD>
                  <TD align="right">{qty(l.quantity)}</TD>
                  <TD align="right">{l.returned ? qty(l.returned) : "–"}</TD>
                  <TD>
                    <Field label={`Units of ${name} coming back`} hideLabel htmlFor={id} error={problems[l.id]}>
                      <Input
                        {...fieldAria(id, problems[l.id])}
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder={`0 to ${left}`}
                        value={counts[l.id] ?? ""}
                        onChange={(e) => setCounts((c) => ({ ...c, [l.id]: e.target.value }))}
                        sx={{ width: "112px", fontVariantNumeric: "tabular-nums" }}
                      />
                    </Field>
                    {canWriteOff && (
                      <Checkbox
                        label="Opened or damaged: write off"
                        aria-label={`Opened or damaged: write off ${name}`}
                        checked={!!unusable[l.id]}
                        onChange={(e) => setUnusable((u) => ({ ...u, [l.id]: e.target.checked }))}
                        sx={{ mt: 0.5 }}
                      />
                    )}
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
        {problems.lines && (
          <Box component="p" role="alert" sx={{ m: 0, typography: "body2", color: "error.main" }}>
            {problems.lines}
          </Box>
        )}
        {!canWriteOff && (
          <Box component="p" sx={{ m: 0, typography: "caption", color: "text.muted" }}>
            Everything comes back as resellable. Opened or damaged medicines are written off by someone with pharmacy
            management permission.
          </Box>
        )}

        <Field label="Reason" htmlFor="rt-reason" error={problems.reason} required>
          <Textarea
            {...fieldAria("rt-reason", problems.reason, true)}
            rows={2}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>

        {(back > 0n || (!inv && canRefund)) && (
          <Field
            label="Money back by"
            htmlFor="rt-method"
            hint={
              inv
                ? "Card, mobile and bank payments go back the way they were paid."
                : "Only used if the patient paid more than the lowered bill."
            }
            error={problems.method}
            required={back > 0n}
          >
            <Select
              {...fieldAria("rt-method", problems.method, back > 0n)}
              value={method}
              onChange={(e) => setMethod(e.target.value as PaymentMethod | "")}
              sx={{ maxWidth: "260px" }}
            >
              <option value="">Choose…</option>
              {PAYMENT_METHODS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {(back > 0n || !inv) && canRefund && method === "cash" && <CashShiftNotice direction="out" />}

        {inv && amount !== null && amount > 0n && !blocked ? (
          <Box component="p" role="status" sx={{ m: 0, typography: "body2" }}>
            <MoneyText amount={fromCents(amount)} currency={inv.currency} strong /> comes off the bill.{" "}
            {back > 0n ? (
              <>
                They had paid more than that leaves, so{" "}
                <MoneyText amount={fromCents(back)} currency={inv.currency} strong /> goes back to them.
              </>
            ) : (
              <>
                They then owe <MoneyText amount={fromCents(toCents(inv.balance) - amount)} currency={inv.currency} strong />.
              </>
            )}
          </Box>
        ) : null}
        {back > 0n && !canRefund && (
          <Notice tone="caution" title="Money would go back to the patient">
            Giving it back needs refund permission. Ask an accountant to refund the payment first, then record this return:
            it will then give nothing back.
          </Notice>
        )}
        {!inv && !canRefund && (
          <Box component="p" sx={{ m: 0, typography: "caption", color: "text.muted" }}>
            If the patient already paid for these, money has to go back, which needs refund permission: an accountant
            refunds the payment first, then the return is recorded.
          </Box>
        )}
      </Stack>
    </Dialog>
  );
}
