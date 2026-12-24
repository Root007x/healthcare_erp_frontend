"use client";

import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import { cashShiftKeys } from "@/api/cashShifts";
import type {
  PurchaseOrder,
  SupplierAccount,
  SupplierInvoice,
  SupplierPayment,
  SupplierReturn,
  SupplierReturnReason,
} from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  Checkbox,
  DateInput,
  DayText,
  Dialog,
  ErrorNotice,
  Field,
  FormError,
  Ident,
  Input,
  LoadingBlock,
  MoneyText,
  Notice,
  Select,
  Textarea,
  fieldAria,
} from "@/components/ui";
import { ReloadCheck } from "@/components/ReloadCheck";
import { CashShiftNotice } from "@/features/cash-shifts/MyShift";
import { invalidateStock } from "@/features/pharmacy/api";
import { qty } from "@/features/pharmacy/shared";
import { useHospitalToday } from "@/lib/hooks";
import { supplierReturnReasonLabel } from "@/lib/labels";
import { medicineLabel } from "@/lib/medicine";
import { fromCents, normaliseAmount, toCents } from "@/lib/money";
import { PAYMENT_METHODS, positiveAmount, type FormPaymentMethod } from "@/lib/moneyFields";
import { PURCHASING_READERS, purchasingKeys, useSupplierDeliveries } from "./api";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";

/** After a write to a supplier's account: the account, the payables report and any drawer. */
function useRefresh(supplierId: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: purchasingKeys.account(supplierId) });
    void qc.invalidateQueries({ queryKey: purchasingKeys.payables });
    void qc.invalidateQueries({ queryKey: cashShiftKeys.all });
  };
}

/** The answer never came: the write may or may not have happened. Never resent (guide 9.3). */
function Unconfirmed({ what, onClose }: { what: string; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={() => onClose()} title="Check before trying again" size="sm">
      <Stack spacing={2}>
        <Notice tone="caution" live="assertive" title={`We couldn't confirm the ${what}`}>
          The connection dropped before the server answered, so it may or may not have been recorded.{" "}
          <ReloadCheck>Close this and look at the supplier&apos;s account, which has just been reloaded, before recording it again.</ReloadCheck>
        </Notice>
        <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
          <Button variant="primary" onClick={onClose} autoFocus>
            Check the account
          </Button>
        </Box>
      </Stack>
    </Dialog>
  );
}

const lost = (err: unknown) => isApiError(err) && err.networkError;

/* ---------------------------------------------------------------- invoices */

/**
 * Record a supplier's bill as it arrived (`purchasing:bill`). The deliveries it covers are
 * offered as checkboxes when the user can read orders; their value is shown beside the
 * amount, and a difference is allowed but highlighted (guide 3.10).
 */
export function InvoiceDialog({ account, onClose }: { account: SupplierAccount; onClose: () => void }) {
  const { canAny } = useAuth();
  const today = useHospitalToday();
  const refresh = useRefresh(account.supplier.id);
  const canPick = canAny(...PURCHASING_READERS);
  const orders = useSupplierDeliveries(account.supplier.id, canPick);
  const [number, setNumber] = useState("");
  const [date, setDate] = useState(today);
  const [due, setDue] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [top, setTop] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState(false);

  // Deliveries already on a live invoice can't be named again.
  const billed = new Set(account.invoices.filter((i) => !i.cancellation).flatMap((i) => i.deliveries.map((d) => d.id)));
  const open = (orders.data ?? []).flatMap((o) => o.deliveries.map((d) => ({ order: o, delivery: d }))).filter((x) => !billed.has(x.delivery.id));
  const valueOf = (o: PurchaseOrder, deliveryId: string): bigint | null => {
    const d = o.deliveries.find((x) => x.id === deliveryId)!;
    if (d.lines.some((l) => l.unit_cost === null)) return null;
    return d.lines.reduce((s, l) => s + toCents(l.unit_cost!) * BigInt(l.quantity), 0n);
  };
  const pickedValues = open.filter((x) => picked.includes(x.delivery.id)).map((x) => valueOf(x.order, x.delivery.id));
  const pickedValue = pickedValues.length && pickedValues.every((v) => v !== null) ? pickedValues.reduce((s, v) => s! + v!, 0n)! : null;
  const typed = positiveAmount(amount);
  const differs = pickedValue !== null && typed !== null && toCents(typed) !== pickedValue;

  const save = async () => {
    setTop(null);
    const p: Record<string, string> = {};
    if (!number.trim()) p.number = "The number on the supplier's invoice.";
    if (!date) p.date = "The date on the invoice.";
    else if (date > today) p.date = "It can't be in the future.";
    if (due && date && due < date) p.due = "It can't be before the invoice date.";
    if (!typed) p.amount = "Enter an amount above zero, like 5040.00.";
    setProblems(p);
    if (Object.keys(p).length) return;
    setBusy(true);
    try {
      const inv = await api.post<SupplierInvoice>(`/suppliers/${account.supplier.id}/invoices`, {
        invoice_number: number.trim(),
        invoice_date: date,
        due_date: due || undefined,
        amount: typed,
        delivery_ids: picked,
        note: note.trim() || undefined,
      });
      refresh();
      toast.success(`Invoice recorded as ${inv.number}`);
      onClose();
    } catch (err) {
      refresh();
      if (lost(err)) setGone(true);
      else setTop(err);
    } finally {
      setBusy(false);
    }
  };

  if (gone) return <Unconfirmed what="invoice" onClose={onClose} />;
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Record an invoice from ${account.supplier.name}`}
      description="As the supplier billed it. A wrong one is cancelled and recorded again, never changed."
      size="lg"
      dismissable={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={save}>
            Record invoice
          </Button>
        </>
      }
    >
      <Stack spacing={2}>
        <FormError error={top} />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
          <Field label="Supplier's invoice number" htmlFor="sinv-number" error={problems.number} required>
            <Input {...fieldAria("sinv-number", problems.number)} maxLength={50} autoComplete="off" autoFocus value={number} onChange={(e) => setNumber(e.target.value)} />
          </Field>
          <Field label="Amount" htmlFor="sinv-amount" error={problems.amount} required>
            <Input
              {...fieldAria("sinv-amount", problems.amount)}
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              sx={{ fontVariantNumeric: "tabular-nums" }}
            />
          </Field>
          <Field label="Invoice date" htmlFor="sinv-date" error={problems.date} required>
            <DateInput {...fieldAria("sinv-date", problems.date)} max={today} value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Due date" htmlFor="sinv-due" error={problems.due} hint="The invoice date if left empty." optional>
            <DateInput {...fieldAria("sinv-due", problems.due, true)} min={date || undefined} value={due} onChange={(e) => setDue(e.target.value)} />
          </Field>
        </Box>

        <Box component="fieldset" sx={{ m: 0, p: 0, border: 0 }}>
          <Box component="legend" sx={{ typography: "body2", fontWeight: 500, mb: 1 }}>
            Deliveries it covers
          </Box>
          {!canPick ? (
            <Box component="p" sx={{ m: 0, typography: "body2", color: "text.secondary" }}>
              Naming deliveries needs the right to read purchase orders. The invoice can be recorded without them.
            </Box>
          ) : orders.error ? (
            <ErrorNotice error={orders.error} onRetry={() => orders.refetch()} compact />
          ) : orders.isPending ? (
            <LoadingBlock label="Loading deliveries" />
          ) : open.length === 0 ? (
            <Box component="p" sx={{ m: 0, typography: "body2", color: "text.secondary" }}>
              Every delivery from this supplier is already on an invoice.
            </Box>
          ) : (
            <Stack spacing={0.5}>
              {open.map(({ order, delivery }) => {
                const v = valueOf(order, delivery.id);
                return (
                  <Checkbox
                    key={delivery.id}
                    checked={picked.includes(delivery.id)}
                    onChange={(e) => setPicked((ps) => (e.target.checked ? [...ps, delivery.id] : ps.filter((x) => x !== delivery.id)))}
                    label={
                      <>
                        {delivery.number}, challan {delivery.challan_number}, on {order.number}:{" "}
                        {v === null ? "some costs unknown" : <MoneyText amount={fromCents(v)} />}
                      </>
                    }
                    hint={<DayText day={delivery.received_at.slice(0, 10)} />}
                  />
                );
              })}
            </Stack>
          )}
          {picked.length > 0 && (
            <Box component="p" role="status" sx={{ m: 0, mt: 1, typography: "body2", ...(differs && { color: "warning.dark", fontWeight: 500 }) }}>
              {pickedValue === null ? (
                "The deliveries' value is unknown: some costs weren't agreed."
              ) : (
                <>
                  The deliveries come to <MoneyText amount={fromCents(pickedValue)} />
                  {differs ? (
                    <>
                      ; the invoice is{" "}
                      <MoneyText amount={fromCents(toCents(typed!) > pickedValue ? toCents(typed!) - pickedValue : pickedValue - toCents(typed!))} />{" "}
                      {toCents(typed!) > pickedValue ? "more" : "less"}. Check the bill before recording it.
                    </>
                  ) : (
                    "."
                  )}
                </>
              )}
            </Box>
          )}
        </Box>
        <Field label="Note" htmlFor="sinv-note" optional>
          <Textarea {...fieldAria("sinv-note")} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </Stack>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- payments */

/**
 * Pay towards the supplier's account (`purchasing:pay`): never more than the balance, nor
 * towards invoices the payer recorded (someone else pays those). Cash comes out of the
 * payer's own drawer.
 */
export function PayDialog({ account, onClose }: { account: SupplierAccount; onClose: () => void }) {
  const { user } = useAuth();
  const refresh = useRefresh(account.supplier.id);
  const balance = toCents(account.balance);
  // Predict the server's rule: what isn't on invoices this user recorded, less what's settled.
  const settled = toCents(account.invoiced) - balance;
  const notMine = account.invoices
    .filter((i) => !i.cancellation && i.recorded_by.id !== user?.id)
    .reduce((s, i) => s + toCents(i.amount), 0n);
  const payable = notMine - settled < balance ? notMine - settled : balance;
  const [amount, setAmount] = useState(payable > 0n ? fromCents(payable) : "");
  const [method, setMethod] = useState<FormPaymentMethod>("bank_transfer");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [top, setTop] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState(false);

  const save = async () => {
    setTop(null);
    const a = positiveAmount(amount);
    setProblem(!a ? "Enter an amount above zero." : toCents(a) > balance ? `At most ${fromCents(balance > 0n ? balance : 0n)}: what the supplier is owed.` : null);
    if (!a || toCents(a) > balance) return;
    setBusy(true);
    try {
      const p = await api.post<SupplierPayment>(`/suppliers/${account.supplier.id}/payments`, {
        amount: a,
        method,
        reference: reference.trim() || undefined,
        note: note.trim() || undefined,
      });
      refresh();
      toast.success(`Payment ${p.number} recorded`);
      onClose();
    } catch (err) {
      refresh();
      // Money: a lost answer is never resent (guide 9.3).
      if (lost(err)) setGone(true);
      else setTop(err);
    } finally {
      setBusy(false);
    }
  };

  if (gone) return <Unconfirmed what="payment" onClose={onClose} />;
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Pay ${account.supplier.name}`}
      size="md"
      dismissable={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={save} disabledReason={payable <= 0n ? "Nothing here is yours to pay." : null}>
            Record payment
          </Button>
        </>
      }
    >
      <Stack spacing={2}>
        <FormError error={top} />
        <Box component="p" sx={{ m: 0, typography: "body2" }}>
          Owed <MoneyText amount={account.balance} strong />
          {toCents(account.overdue) > 0n && (
            <>
              , of which <MoneyText amount={account.overdue} /> is overdue
            </>
          )}
          .
        </Box>
        {payable < balance && (
          <Notice tone="caution" title={payable > 0n ? `You can pay at most ${fromCents(payable)}` : "Someone else pays this"}>
            Invoices you recorded yourself are paid by someone else.
          </Notice>
        )}
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
          <Field label="Amount" htmlFor="spay-amount" error={problem ?? undefined} required>
            <Input
              {...fieldAria("spay-amount", problem ?? undefined)}
              inputMode="decimal"
              autoComplete="off"
              autoFocus
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              sx={{ fontVariantNumeric: "tabular-nums" }}
            />
          </Field>
          <Field label="Method" htmlFor="spay-method" required>
            <Select {...fieldAria("spay-method")} value={method} onChange={(e) => setMethod(e.target.value as FormPaymentMethod)}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
        </Box>
        {method === "cash" && <CashShiftNotice direction="out" />}
        <Field label="Reference" htmlFor="spay-ref" hint="Transfer, cheque or slip number." optional>
          <Input {...fieldAria("spay-ref", undefined, true)} maxLength={100} autoComplete="off" value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
        <Field label="Note" htmlFor="spay-note" optional>
          <Textarea {...fieldAria("spay-note")} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </Stack>
    </Dialog>
  );
}

/** What reversing a payment does, by method. */
export function ReversalConsequence({ payment: p, supplier }: { payment: SupplierPayment; supplier: string }) {
  return p.method === "cash" ? (
    <>
      {supplier} is owed <MoneyText amount={p.amount} /> again, and the cash goes back into your cash shift: do this with
      the money in hand.
    </>
  ) : (
    <>
      The payment counts for nothing from now on, and {supplier} is owed <MoneyText amount={p.amount} /> again. This
      can&apos;t be undone.
    </>
  );
}

/* ----------------------------------------------------------------- returns */

interface ReturnRow {
  key: string;
  order: PurchaseOrder;
  deliveryNumber: string;
  lineId: string;
  name: string;
  batch: string;
  expiry: string;
  arrived: number;
  cost: string | null;
}

const REASONS = Object.entries(supplierReturnReasonLabel) as [SupplierReturnReason, string][];

/**
 * Send stock back to the supplier it came from (`pharmacy:manage`), picked by arrival so
 * the batch and its cost are known. The server checks what may still go back; a credit
 * above the cost, or for an unknown cost, also needs `purchasing:bill`.
 */
export function SupplierReturnDialog({ supplierId, supplierName, onClose }: { supplierId: string; supplierName: string; onClose: () => void }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const refresh = useRefresh(supplierId);
  const orders = useSupplierDeliveries(supplierId, true);
  const canCredit = can("purchasing:bill");
  const [reason, setReason] = useState<SupplierReturnReason | "">("");
  const [note, setNote] = useState("");
  const [units, setUnits] = useState<Record<string, string>>({});
  const [credits, setCredits] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [top, setTop] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState(false);
  const [done, setDone] = useState<SupplierReturn | null>(null);

  const rows: ReturnRow[] = useMemo(
    () =>
      (orders.data ?? []).flatMap((o) =>
        o.deliveries.flatMap((d) =>
          d.lines.map((l) => ({
            key: l.id,
            order: o,
            deliveryNumber: d.number,
            lineId: l.id,
            name: medicineLabel(l.medicine),
            batch: l.batch_number,
            expiry: l.expiry_date,
            arrived: l.quantity,
            cost: l.unit_cost,
          })),
        ),
      ),
    [orders.data],
  );

  const save = async () => {
    setTop(null);
    const p: Record<string, string> = {};
    if (!reason) p.reason = "Choose why it goes back.";
    const lines = rows.filter((r) => (units[r.key] ?? "").trim() !== "");
    for (const r of lines) {
      const n = Number(units[r.key]);
      if (!Number.isInteger(n) || n < 1) p[`q${r.key}`] = "Whole units.";
      else if (n > r.arrived) p[`q${r.key}`] = `Only ${qty(r.arrived)} arrived.`;
      const c = (credits[r.key] ?? "").trim();
      if (c && normaliseAmount(c) === null) p[`c${r.key}`] = "Up to two decimals.";
      // The server would refuse it (403): only purchasing:bill credits more than the cost.
      else if (c && r.cost && !canCredit && toCents(normaliseAmount(c)!) > toCents(r.cost)) p[`c${r.key}`] = `At most the cost, ${r.cost}.`;
      else if (!c && r.cost === null) p[`c${r.key}`] = "Its cost is unknown: give the credit per unit.";
    }
    if (!lines.length) p.rows = "Enter the units of at least one arrival.";
    setProblems(p);
    if (Object.keys(p).length) return;
    setBusy(true);
    try {
      const r = await api.post<SupplierReturn>(`/suppliers/${supplierId}/returns`, {
        reason,
        note: note.trim() || undefined,
        lines: lines.map((l) => {
          const c = (credits[l.key] ?? "").trim();
          return { delivery_line_id: l.lineId, quantity: Number(units[l.key]), ...(c ? { unit_credit: normaliseAmount(c) } : {}) };
        }),
      });
      refresh();
      invalidateStock(qc);
      setDone(r);
    } catch (err) {
      refresh();
      invalidateStock(qc);
      // Stock and money: a lost answer is never resent (guide 9.3).
      if (lost(err)) setGone(true);
      else setTop(err);
    } finally {
      setBusy(false);
    }
  };

  if (gone) {
    return (
      <Dialog open onOpenChange={() => onClose()} title="Check before trying again" size="sm">
        <Stack spacing={2}>
          <Notice tone="caution" live="assertive" title="We couldn't confirm the return">
            The connection dropped before the server answered, so the stock may or may not have left. Look at the batches&apos;
            ledgers before recording it again.
          </Notice>
          <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
            <Button variant="primary" onClick={onClose} autoFocus>
              Close
            </Button>
          </Box>
        </Stack>
      </Dialog>
    );
  }
  if (done) {
    return (
      <Dialog open onOpenChange={() => onClose()} title={`Returned to ${supplierName}`} size="sm">
        <Stack spacing={2}>
          <Notice tone="calm" live="polite" title={`Return ${done.number} recorded`}>
            {qty(done.lines.reduce((s, l) => s + l.quantity, 0))} units left stock. {supplierName} is owed{" "}
            <MoneyText amount={done.credit} /> less.
          </Notice>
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
      title={`Return stock to ${supplierName}`}
      description="Pick the arrivals the units came in. The units leave stock and the supplier's account is credited."
      size="xl"
      dismissable={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={save} disabledReason={rows.length ? null : "Nothing has arrived from this supplier."}>
            Send back
          </Button>
        </>
      }
    >
      <Stack spacing={2}>
        <FormError error={top} />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "220px minmax(0, 1fr)" } }}>
          <Field label="Reason" htmlFor="sret-reason" error={problems.reason} required>
            <Select {...fieldAria("sret-reason", problems.reason)} value={reason} onChange={(e) => setReason(e.target.value as SupplierReturnReason)}>
              <option value="">Choose…</option>
              {REASONS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Note" htmlFor="sret-note" optional>
            <Textarea {...fieldAria("sret-note")} rows={1} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </Box>
        {problems.rows && (
          <Box role="alert" sx={{ typography: "body2", color: "error.main" }}>
            {problems.rows}
          </Box>
        )}
        {orders.error ? (
          <ErrorNotice error={orders.error} onRetry={() => orders.refetch()} compact />
        ) : orders.isPending ? (
          <LoadingBlock label="Loading what arrived" />
        ) : rows.length === 0 ? (
          <Box component="p" sx={{ m: 0, typography: "body2", color: "text.secondary" }}>
            Nothing has arrived from this supplier on an order.
          </Box>
        ) : (
          <Box component="ol" sx={{ m: 0, p: 0, listStyle: "none", "& > :not(:last-child)": { mb: 1.5, pb: 1.5, borderBottom: 1, borderColor: "divider" } }}>
            {rows.map((r) => {
              const label = `${r.name}, batch ${r.batch}, ${r.deliveryNumber}`;
              const lockedCredit = r.cost === null && !canCredit;
              return (
                <Box
                  component="li"
                  key={r.key}
                  sx={{ display: "grid", gap: 1.5, alignItems: "start", gridTemplateColumns: { xs: "1fr", md: "minmax(0, 1fr) 110px 150px" } }}
                >
                  <Box>
                    <Box sx={{ fontWeight: 500 }}>{r.name}</Box>
                    <Box sx={{ typography: "caption", color: "text.secondary" }}>
                      Batch {r.batch}, expires <DayText day={r.expiry} />. {qty(r.arrived)} arrived on <Ident>{r.deliveryNumber}</Ident> ({r.order.number})
                      {r.cost ? (
                        <>
                          {" "}
                          at <MoneyText amount={r.cost} /> each
                        </>
                      ) : (
                        ", cost unknown"
                      )}
                      .
                    </Box>
                  </Box>
                  <Field label="Units back" htmlFor={`sret-q-${r.key}`} error={problems[`q${r.key}`]}>
                    <Input
                      {...fieldAria(`sret-q-${r.key}`, problems[`q${r.key}`])}
                      aria-label={`Units back, ${label}`}
                      inputMode="numeric"
                      autoComplete="off"
                      disabled={lockedCredit}
                      value={units[r.key] ?? ""}
                      onChange={(e) => setUnits((u) => ({ ...u, [r.key]: e.target.value }))}
                      sx={{ fontVariantNumeric: "tabular-nums" }}
                    />
                  </Field>
                  <Field
                    label="Credit per unit"
                    htmlFor={`sret-c-${r.key}`}
                    error={problems[`c${r.key}`]}
                    hint={lockedCredit ? "Cost unknown: returning it needs purchasing:bill." : r.cost ? (canCredit ? "The cost if empty." : "The cost if empty; lower only.") : undefined}
                  >
                    <Input
                      {...fieldAria(`sret-c-${r.key}`, problems[`c${r.key}`], !!(lockedCredit || r.cost))}
                      aria-label={`Credit per unit, ${label}`}
                      inputMode="decimal"
                      autoComplete="off"
                      disabled={lockedCredit}
                      value={credits[r.key] ?? ""}
                      onChange={(e) => setCredits((c) => ({ ...c, [r.key]: e.target.value }))}
                      sx={{ fontVariantNumeric: "tabular-nums" }}
                    />
                  </Field>
                </Box>
              );
            })}
          </Box>
        )}
      </Stack>
    </Dialog>
  );
}
