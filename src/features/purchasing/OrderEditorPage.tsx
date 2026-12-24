"use client";

import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { MedicineRef, PurchaseOrder } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  ErrorNotice,
  Field,
  FormError,
  Input,
  LoadingBlock,
  MoneyText,
  Notice,
  PageHeader,
  Section,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Textarea,
  fieldAria,
} from "@/components/ui";
import { MedicinePicker } from "@/features/clinical/MedicinePicker";
import { useLowStock } from "@/features/pharmacy/api";
import { MedicineName, qty } from "@/features/pharmacy/shared";
import { medicineLabel } from "@/lib/medicine";
import { fromCents, normaliseAmount, toCents } from "@/lib/money";
import { invalidatePurchasing, useActiveSuppliers, useOrder, type OrderDraft } from "./api";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import AddRounded from "@mui/icons-material/AddRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";

/** New order, or a draft changed by its author (guide 3.10: `PUT` replaces the whole order). */
export function OrderEditorPage() {
  return (
    <Guard all={["purchasing:order"]}>
      <Editor />
    </Guard>
  );
}

function Editor() {
  const { orderId } = useParams<{ orderId?: string }>();
  const { user } = useAuth();
  const order = useOrder(orderId);
  if (!orderId) return <OrderForm />;
  if (order.error) return <ErrorNotice error={order.error} onRetry={() => order.refetch()} />;
  if (!order.data) return <LoadingBlock label="Opening the order" />;
  // Only its author changes a draft (the server refuses anyone else with a 403).
  if (order.data.status !== "draft" || order.data.created_by.id !== user?.id) {
    return (
      <Notice tone="caution" title={`${order.data.number} can't be changed here`}>
        Only the person who wrote an order changes it, and only while it is a draft.
      </Notice>
    );
  }
  return <OrderForm order={order.data} />;
}

interface Line {
  key: number;
  medicine: MedicineRef | null;
  quantity: string;
  cost: string;
}

let nextKey = 1;
const blank = (): Line => ({ key: nextKey++, medicine: null, quantity: "", cost: "" });

function OrderForm({ order }: { order?: PurchaseOrder }) {
  const router = useRouter();
  const qc = useQueryClient();
  const suppliers = useActiveSuppliers();
  const { can } = useAuth();
  const seesStock = can("pharmacy:read");
  const lowStock = useLowStock(seesStock);
  const [supplierId, setSupplierId] = useState(order?.supplier.id ?? "");
  const [note, setNote] = useState(order?.note ?? "");
  const [lines, setLines] = useState<Line[]>(
    order
      ? order.lines.map((l) => ({ key: nextKey++, medicine: l.medicine, quantity: String(l.quantity), cost: l.unit_cost ?? "" }))
      : [blank()],
  );
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [top, setTop] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const change = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const onOrder = new Set(lines.map((l) => l.medicine?.id).filter(Boolean));
  const addMedicine = (m: MedicineRef, suggested: number) =>
    setLines((ls) => {
      const empty = ls.find((l) => !l.medicine);
      const line = { medicine: m, quantity: String(suggested), cost: "" };
      return empty ? ls.map((l) => (l === empty ? { ...l, ...line } : l)) : [...ls, { key: nextKey++, ...line }];
    });

  const value = lines.every((l) => l.medicine && /^\d+$/.test(l.quantity) && normaliseAmount(l.cost))
    ? lines.reduce((s, l) => s + toCents(normaliseAmount(l.cost)!) * BigInt(Number(l.quantity)), 0n)
    : null;

  const save = async () => {
    setTop(null);
    const p: Record<string, string> = {};
    if (!supplierId) p.supplier = "Choose the supplier.";
    const seen = new Set<string>();
    for (const l of lines) {
      if (!l.medicine) p[`m${l.key}`] = "Choose a medicine.";
      else if (seen.has(l.medicine.id)) p[`m${l.key}`] = "Already on this order: put the whole quantity on one line.";
      else seen.add(l.medicine.id);
      const n = Number(l.quantity);
      if (!Number.isInteger(n) || n < 1 || n > 1_000_000) p[`q${l.key}`] = "Whole units, 1 or more.";
      if (l.cost.trim() && normaliseAmount(l.cost) === null) p[`c${l.key}`] = "Up to two decimals, like 4.50.";
    }
    if (note.length > 500) p.note = "Keep it under 500 characters.";
    setProblems(p);
    if (Object.keys(p).length) return;
    const body: OrderDraft = {
      supplier_id: supplierId,
      note: note.trim() || null,
      lines: lines.map((l) => ({
        medicine_id: l.medicine!.id,
        quantity: Number(l.quantity),
        unit_cost: l.cost.trim() ? normaliseAmount(l.cost) : null,
      })),
    };
    setBusy(true);
    try {
      const saved = order
        ? await api.put<PurchaseOrder>(`/purchase-orders/${order.id}`, body)
        : await api.post<PurchaseOrder>("/purchase-orders", body);
      invalidatePurchasing(qc, saved);
      toast.success(order ? "Draft saved" : `Draft ${saved.number} written`);
      router.push(`/pharmacy/orders/${saved.id}`);
    } catch (err) {
      invalidatePurchasing(qc);
      if (!order && isApiError(err) && err.networkError) {
        setTop(
          new Error(
            "The connection dropped, so the draft may or may not have been saved. Look in the orders list before writing it again.",
          ),
        );
      } else setTop(err);
      setBusy(false);
    }
  };

  const low = (lowStock.data ?? []).filter((s) => !onOrder.has(s.medicine.id));

  return (
    <>
      <PageHeader
        back={order ? { href: `/pharmacy/orders/${order.id}`, label: order.number } : { href: "/pharmacy/orders", label: "Purchase orders" }}
        title={order ? `Change draft ${order.number}` : "New purchase order"}
        description="Saved as a draft. You submit it for approval from the order."
      />
      <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: { lg: "minmax(0, 1fr) 320px" }, alignItems: "start" }}>
        <Stack spacing={2.5}>
          <FormError error={top} />
          {order?.rejection_reason && (
            <Notice tone="caution" title="Sent back by the approver">
              {order.rejection_reason}
            </Notice>
          )}
          <Section title="Supplier">
            <Field label="Supplier" htmlFor="po-supplier" error={problems.supplier} hint="Active suppliers only." required>
              <Select
                {...fieldAria("po-supplier", problems.supplier, true)}
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                sx={{ maxWidth: "360px" }}
              >
                <option value="">Choose…</option>
                {(suppliers.data ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
          </Section>
          <Section title="Medicines" description="Each medicine once. Leave the cost empty if it isn't agreed yet.">
            <Box component="ol" sx={{ m: 0, p: 0, listStyle: "none", "& > :not(:last-child)": { mb: 2 } }}>
              {lines.map((l, i) => (
                <Box
                  component="li"
                  key={l.key}
                  sx={{ display: "grid", gap: 1.5, alignItems: "start", gridTemplateColumns: { xs: "1fr", sm: "minmax(0, 1fr) 120px 140px auto" } }}
                >
                  <MedicinePicker
                    id={`po-m-${l.key}`}
                    n={i + 1}
                    chosen={l.medicine ? { label: medicineLabel(l.medicine), generic: l.medicine.generic_name } : null}
                    error={problems[`m${l.key}`]}
                    onChoose={(m) => change(l.key, { medicine: m })}
                    onClear={() => change(l.key, { medicine: null })}
                    onBlur={() => undefined}
                    fieldRef={() => undefined}
                  />
                  <Field label="Units" htmlFor={`po-q-${l.key}`} error={problems[`q${l.key}`]} required>
                    <Input
                      {...fieldAria(`po-q-${l.key}`, problems[`q${l.key}`], true)}
                      aria-label={`Units of medicine ${i + 1}`}
                      inputMode="numeric"
                      autoComplete="off"
                      value={l.quantity}
                      onChange={(e) => change(l.key, { quantity: e.target.value })}
                      sx={{ fontVariantNumeric: "tabular-nums" }}
                    />
                  </Field>
                  <Field label="Unit cost" htmlFor={`po-c-${l.key}`} error={problems[`c${l.key}`]} optional>
                    <Input
                      {...fieldAria(`po-c-${l.key}`, problems[`c${l.key}`])}
                      aria-label={`Unit cost of medicine ${i + 1}`}
                      inputMode="decimal"
                      autoComplete="off"
                      value={l.cost}
                      onChange={(e) => change(l.key, { cost: e.target.value })}
                      sx={{ fontVariantNumeric: "tabular-nums" }}
                    />
                  </Field>
                  <Box sx={{ pt: { sm: 3 } }}>
                    {lines.length > 1 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Remove medicine ${i + 1}`}
                        icon={<CloseRounded sx={{ fontSize: 16 }} />}
                        onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                      />
                    )}
                  </Box>
                </Box>
              ))}
            </Box>
            <Box sx={{ mt: 2, display: "flex", flexWrap: "wrap", gap: 2, alignItems: "center", justifyContent: "space-between" }}>
              <Button
                size="sm"
                variant="ghost"
                icon={<AddRounded sx={{ fontSize: 16 }} />}
                disabledReason={lines.length >= 100 ? "An order holds at most 100 medicines." : null}
                onClick={() => setLines((ls) => [...ls, blank()])}
              >
                Add a medicine
              </Button>
              <Box component="p" role="status" sx={{ m: 0, typography: "body2" }}>
                {value !== null ? (
                  <>
                    Order value <MoneyText amount={fromCents(value)} strong />
                  </>
                ) : (
                  "The value shows once every line has a cost."
                )}
              </Box>
            </Box>
          </Section>
          <Section title="Note for the supplier">
            <Field label="Note" htmlFor="po-note" hint="Delivery instructions, for example." error={problems.note} optional>
              <Textarea {...fieldAria("po-note", problems.note)} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </Section>
          <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1 }}>
            <Button variant="ghost" onClick={() => router.back()} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={save}>
              Save draft
            </Button>
          </Box>
        </Stack>

        {seesStock && (
          <Section title="Low stock" description="Usable units at or below the reorder level.">
            {lowStock.error ? (
              <ErrorNotice error={lowStock.error} onRetry={() => lowStock.refetch()} compact />
            ) : !lowStock.data ? (
              <LoadingBlock label="Loading low stock" />
            ) : low.length === 0 ? (
              <Box component="p" sx={{ m: 0, typography: "body2", color: "text.muted" }}>
                {lowStock.data.length ? "Everything low is on this order." : "Nothing is low."}
              </Box>
            ) : (
              <Table label="Low stock">
                <THead>
                  <tr>
                    <TH>Medicine</TH>
                    <TH align="right">Usable</TH>
                    <TH>
                      <Box component="span" sx={{ position: "absolute", left: -9999 }}>
                        Add
                      </Box>
                    </TH>
                  </tr>
                </THead>
                <TBody>
                  {low.map((s) => (
                    <TR key={s.medicine.id}>
                      <TD>
                        <MedicineName medicine={s.medicine} generic={false} />
                        <Box sx={{ typography: "caption", color: "text.muted" }}>reorder at {qty(s.reorder_level)}</Box>
                      </TD>
                      <TD align="right">{qty(s.usable)}</TD>
                      <TD>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Add ${s.medicine.name} to the order`}
                          onClick={() => addMedicine(s.medicine, Math.max(s.reorder_level * 2 - s.usable, 1))}
                        >
                          Add
                        </Button>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </Section>
        )}
      </Box>
    </>
  );
}
