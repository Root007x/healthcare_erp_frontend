"use client";

import { useState } from "react";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { PurchaseOrder, PurchaseOrderLine } from "@/api/types";
import {
  Button,
  DateInput,
  Dialog,
  Field,
  FormError,
  Input,
  MoneyText,
  Notice,
  Textarea,
  fieldAria,
} from "@/components/ui";
import { qty } from "@/features/pharmacy/shared";
import { useHospitalToday } from "@/lib/hooks";
import { medicineLabel } from "@/lib/medicine";
import { normaliseAmount } from "@/lib/money";
import type { DeliveryInput } from "./api";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import AddRounded from "@mui/icons-material/AddRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";

interface Row {
  key: number;
  line: PurchaseOrderLine;
  batch: string;
  expiry: string;
  quantity: string;
  cost: string;
}

let nextKey = 1;

/**
 * Receive one delivery against an approved order (guide 3.10): prefilled from what is
 * still outstanding, one row per batch, and a line may arrive as two batches. It adds
 * stock, so a lost answer is never resent: the order is reloaded and the person decides.
 */
export function ReceiveDialog({
  order,
  onClose,
  onReceived,
  recheck,
}: {
  order: PurchaseOrder;
  onClose: () => void;
  onReceived: (order: PurchaseOrder) => void;
  recheck: () => Promise<PurchaseOrder>;
}) {
  const today = useHospitalToday();
  const [challan, setChallan] = useState("");
  const [note, setNote] = useState("");
  const [rows, setRows] = useState<Row[]>(() =>
    order.lines
      .filter((l) => l.outstanding > 0)
      .map((l) => ({ key: nextKey++, line: l, batch: "", expiry: "", quantity: String(l.outstanding), cost: l.unit_cost ?? "" })),
  );
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [top, setTop] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState<{ before: number; after: number | null } | null>(null);

  const change = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const split = (r: Row) =>
    setRows((rs) => {
      const i = rs.indexOf(r);
      return [...rs.slice(0, i + 1), { ...r, key: nextKey++, batch: "", expiry: "", quantity: "" }, ...rs.slice(i + 1)];
    });
  const arrivedTotal = (o: PurchaseOrder) => o.lines.reduce((s, l) => s + l.received, 0);

  const send = async () => {
    setTop(null);
    const p: Record<string, string> = {};
    if (!challan.trim()) p.challan = "Copy the number from the supplier's challan.";
    const coming = rows.filter((r) => r.quantity.trim() !== "" && r.quantity.trim() !== "0");
    const perLine = new Map<string, number>();
    for (const r of coming) {
      const n = Number(r.quantity);
      if (!Number.isInteger(n) || n < 1) p[`q${r.key}`] = "Whole units, or leave it empty.";
      else perLine.set(r.line.id, (perLine.get(r.line.id) ?? 0) + n);
      if (!r.batch.trim()) p[`b${r.key}`] = "The batch number on the pack.";
      if (!r.expiry) p[`e${r.key}`] = "The expiry date on the pack.";
      else if (r.expiry <= today) p[`e${r.key}`] = "Already expired: don't receive it.";
      if (r.cost.trim() && normaliseAmount(r.cost) === null) p[`c${r.key}`] = "Up to two decimals, like 4.50.";
    }
    for (const r of coming) {
      const total = perLine.get(r.line.id) ?? 0;
      if (total > r.line.outstanding && !p[`q${r.key}`]) {
        p[`q${r.key}`] = `Only ${qty(r.line.outstanding)} still on order${total !== Number(r.quantity) ? " across its batches" : ""}.`;
      }
    }
    if (!coming.length) p.rows = "Enter the units of at least one medicine.";
    setProblems(p);
    if (Object.keys(p).length) return;

    const body: DeliveryInput = {
      challan_number: challan.trim(),
      note: note.trim() || null,
      lines: coming.map((r) => ({
        order_line_id: r.line.id,
        batch_number: r.batch.trim(),
        expiry_date: r.expiry,
        quantity: Number(r.quantity),
        ...(r.cost.trim() ? { unit_cost: normaliseAmount(r.cost)! } : {}),
      })),
    };
    setBusy(true);
    const post = () => api.post<PurchaseOrder>(`/purchase-orders/${order.id}/deliveries`, body);
    try {
      let next: PurchaseOrder;
      try {
        next = await post();
      } catch (err) {
        // Its one plain 409: another delivery created the same lot that moment, nothing
        // was received. Guide 3.10 says to send it once more.
        if (isApiError(err) && err.status === 409 && !err.networkError) next = await post();
        else throw err;
      }
      onReceived(next);
      toast.success(`Delivery received: ${qty(body.lines.reduce((s, l) => s + l.quantity, 0))} units in stock`);
      onClose();
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        const before = arrivedTotal(order);
        let after: number | null = null;
        try {
          const fresh = await recheck();
          onReceived(fresh);
          after = arrivedTotal(fresh);
        } catch {
          /* Still offline: say so below. */
        }
        setLost({ before, after });
      } else setTop(err);
    } finally {
      setBusy(false);
    }
  };

  if (lost) {
    const sent = rows.reduce((s, r) => s + (Number(r.quantity) || 0), 0);
    return (
      <Dialog open onOpenChange={() => onClose()} title="Check before receiving again" size="sm">
        <Stack spacing={2}>
          <Notice tone="caution" live="assertive" title="We couldn't confirm the delivery">
            The connection dropped before the server answered.{" "}
            {lost.after === null
              ? "We couldn't reload the order either. When the connection is back, look at its deliveries before receiving this challan again."
              : lost.after - lost.before >= sent
                ? `The order now shows ${qty(lost.after - lost.before)} more units arrived, so it most likely went through. Check its deliveries for challan ${challan.trim()}.`
                : "The order shows no new arrivals, so it most likely didn't go through. Check its deliveries, then receive it again."}
          </Notice>
          <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
            <Button variant="primary" onClick={onClose} autoFocus>
              Look at the order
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
      title={`Receive a delivery on ${order.number}`}
      description={`From ${order.supplier.name}. Leave the units empty for anything that didn't come.`}
      size="xl"
      dismissable={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={send}>
            Receive into stock
          </Button>
        </>
      }
    >
      <Stack spacing={2.5}>
        <FormError error={top} />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "220px minmax(0, 1fr)" } }}>
          <Field label="Challan number" htmlFor="dl-challan" error={problems.challan} required>
            <Input
              {...fieldAria("dl-challan", problems.challan, true)}
              maxLength={50}
              autoComplete="off"
              autoFocus
              value={challan}
              onChange={(e) => setChallan(e.target.value)}
            />
          </Field>
          <Field label="Note" htmlFor="dl-note" optional>
            <Textarea {...fieldAria("dl-note")} rows={1} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </Box>
        {problems.rows && (
          <Box role="alert" sx={{ typography: "body2", color: "error.main" }}>
            {problems.rows}
          </Box>
        )}
        <Box component="ol" sx={{ m: 0, p: 0, listStyle: "none", "& > :not(:last-child)": { mb: 2, pb: 2, borderBottom: 1, borderColor: "divider" } }}>
          {rows.map((r) => {
            const same = rows.filter((x) => x.line.id === r.line.id);
            const first = same[0] === r;
            const medicine = medicineLabel(r.line.medicine);
            // Each row's fields need their own accessible names: "…, batch 2" after the first.
            const name = first ? medicine : `${medicine}, batch ${same.indexOf(r) + 1}`;
            const cost = normaliseAmount(r.cost);
            const differs = !!cost && !!r.line.unit_cost && cost !== r.line.unit_cost;
            return (
              <Box component="li" key={r.key} aria-label={name}>
                <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", columnGap: 1.5, mb: 1 }}>
                  <Box component="span" sx={{ fontWeight: 500 }}>
                    {first ? medicine : `${medicine}: batch ${same.indexOf(r) + 1}`}
                  </Box>
                  {first && (
                    <Box component="span" sx={{ typography: "caption", color: "text.secondary" }}>
                      ordered {qty(r.line.quantity)}, arrived {qty(r.line.received)}, still to come {qty(r.line.outstanding)}
                    </Box>
                  )}
                </Box>
                <Box sx={{ display: "grid", gap: 1.5, alignItems: "start", gridTemplateColumns: { xs: "1fr 1fr", md: "minmax(0, 1fr) 170px 110px 130px auto" } }}>
                  <Field label="Batch number" htmlFor={`dl-b-${r.key}`} error={problems[`b${r.key}`]}>
                    <Input
                      {...fieldAria(`dl-b-${r.key}`, problems[`b${r.key}`])}
                      aria-label={`Batch number, ${name}`}
                      maxLength={50}
                      autoComplete="off"
                      value={r.batch}
                      onChange={(e) => change(r.key, { batch: e.target.value })}
                    />
                  </Field>
                  <Field label="Expires" htmlFor={`dl-e-${r.key}`} error={problems[`e${r.key}`]}>
                    <DateInput
                      {...fieldAria(`dl-e-${r.key}`, problems[`e${r.key}`])}
                      aria-label={`Expiry date, ${name}`}
                      min={today}
                      max="2999-12-31"
                      value={r.expiry}
                      onChange={(e) => change(r.key, { expiry: e.target.value })}
                    />
                  </Field>
                  <Field label="Units" htmlFor={`dl-q-${r.key}`} error={problems[`q${r.key}`]}>
                    <Input
                      {...fieldAria(`dl-q-${r.key}`, problems[`q${r.key}`])}
                      aria-label={`Units, ${name}`}
                      inputMode="numeric"
                      autoComplete="off"
                      value={r.quantity}
                      onChange={(e) => change(r.key, { quantity: e.target.value })}
                      sx={{ fontVariantNumeric: "tabular-nums" }}
                    />
                  </Field>
                  <Field
                    label="Unit cost"
                    htmlFor={`dl-c-${r.key}`}
                    error={problems[`c${r.key}`]}
                    hint={
                      differs ? (
                        <Box component="span" sx={{ color: "warning.dark", fontWeight: 500 }}>
                          Agreed <MoneyText amount={r.line.unit_cost!} />
                        </Box>
                      ) : r.line.unit_cost ? undefined : (
                        "No agreed cost"
                      )
                    }
                  >
                    <Input
                      {...fieldAria(`dl-c-${r.key}`, problems[`c${r.key}`])}
                      aria-label={`Unit cost, ${name}`}
                      inputMode="decimal"
                      autoComplete="off"
                      value={r.cost}
                      onChange={(e) => change(r.key, { cost: e.target.value })}
                      sx={{ fontVariantNumeric: "tabular-nums" }}
                    />
                  </Field>
                  <Box sx={{ pt: { md: 3 } }}>
                    {first ? (
                      <Button size="sm" variant="ghost" icon={<AddRounded sx={{ fontSize: 16 }} />} onClick={() => split(r)} aria-label={`Add another batch of ${medicine}`}>
                        Batch
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Remove ${name}`}
                        icon={<CloseRounded sx={{ fontSize: 16 }} />}
                        onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                      />
                    )}
                  </Box>
                </Box>
              </Box>
            );
          })}
        </Box>
      </Stack>
    </Dialog>
  );
}
