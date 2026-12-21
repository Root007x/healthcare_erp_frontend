"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/api/client";
import { cashShiftKeys } from "@/api/cashShifts";
import type { AccountInvoice, SupplierAccount, SupplierPayment } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  ButtonLink,
  DateTimeText,
  DayText,
  ErrorNotice,
  Ident,
  KeyValues,
  LoadingBlock,
  MoneyText,
  PageHeader,
  ReasonDialog,
  Section,
  StatusMark,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { qty } from "@/features/pharmacy/shared";
import { paymentMethodLabel, supplierReturnReasonLabel } from "@/lib/labels";
import { toCents } from "@/lib/money";
import { PAYABLES_READERS, PURCHASING_READERS, purchasingKeys, useSupplier, useSupplierAccount } from "./api";
import { SupplierDialog } from "./SuppliersPage";
import { InvoiceDialog, PayDialog, ReversalConsequence, SupplierReturnDialog } from "./supplierMoney";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";

/**
 * One supplier (guide 3.10): their details for purchasing and the pharmacy, and their
 * account (invoices, payments, returns) for those who bill, pay or read the books.
 */
export function SupplierPage() {
  return (
    <Guard any={[...PURCHASING_READERS, ...PAYABLES_READERS]}>
      <Supplier />
    </Guard>
  );
}

type Open = "invoice" | "pay" | "return" | "edit" | null;

function Supplier() {
  const { supplierId } = useParams<{ supplierId: string }>();
  const { can, canAny } = useAuth();
  const readsSupplier = canAny(...PURCHASING_READERS);
  const readsAccount = canAny(...PAYABLES_READERS);
  const supplier = useSupplier(supplierId);
  const account = useSupplierAccount(supplierId);
  const [open, setOpen] = useState<Open>(null);

  const error = (readsSupplier && supplier.error) || (readsAccount && account.error);
  if (error) return <ErrorNotice error={error} onRetry={() => (readsSupplier ? supplier.refetch() : account.refetch())} />;
  const name = supplier.data?.name ?? account.data?.supplier.name;
  if (!name || (readsAccount && !account.data)) return <LoadingBlock label="Opening the supplier" />;
  const s = supplier.data;

  return (
    <>
      <PageHeader
        back={readsSupplier ? { href: "/pharmacy/suppliers", label: "Suppliers" } : { href: "/billing/payables", label: "Payables" }}
        title={name}
        meta={
          <>
            {s && !s.is_active && <StatusMark tone="muted">Inactive</StatusMark>}
            {s?.contact_person && <span>{s.contact_person}</span>}
            {s?.phone && <span>{s.phone}</span>}
            {s?.email && <span>{s.email}</span>}
          </>
        }
        actions={
          <>
            {readsAccount && account.data && can("purchasing:bill") && (
              <Button variant="primary" onClick={() => setOpen("invoice")}>
                Record an invoice
              </Button>
            )}
            {account.data && can("purchasing:pay") && (
              <Button onClick={() => setOpen("pay")} disabledReason={toCents(account.data.balance) > 0n ? null : "Nothing is owed to this supplier."}>
                Pay supplier
              </Button>
            )}
            {can("pharmacy:manage") && readsSupplier && <Button onClick={() => setOpen("return")}>Return stock</Button>}
            {s && can("purchasing:order") && <Button variant="ghost" onClick={() => setOpen("edit")}>Edit details</Button>}
          </>
        }
      />

      <Stack spacing={2.5}>
        {s?.address && (
          <Section title="Address">
            <Box component="p" sx={{ m: 0, whiteSpace: "pre-line" }}>
              {s.address}
            </Box>
          </Section>
        )}
        {readsSupplier && (
          <Box>
            <ButtonLink href={`/pharmacy/orders?supplier=${supplierId}`} variant="secondary" size="sm">
              Orders to {name}
            </ButtonLink>
          </Box>
        )}
        {account.data && <Account account={account.data} />}
      </Stack>

      {open === "invoice" && account.data && <InvoiceDialog account={account.data} onClose={() => setOpen(null)} />}
      {open === "pay" && account.data && <PayDialog account={account.data} onClose={() => setOpen(null)} />}
      {open === "return" && <SupplierReturnDialog supplierId={supplierId} supplierName={name} onClose={() => setOpen(null)} />}
      {open === "edit" && s && <SupplierDialog supplier={s} onClose={() => setOpen(null)} />}
    </>
  );
}

function Account({ account: a }: { account: SupplierAccount }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [cancelling, setCancelling] = useState<AccountInvoice | null>(null);
  const [reversing, setReversing] = useState<SupplierPayment | null>(null);
  const balance = toCents(a.balance);
  const overdue = toCents(a.overdue) > 0n;

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: purchasingKeys.account(a.supplier.id) });
    void qc.invalidateQueries({ queryKey: purchasingKeys.payables });
    void qc.invalidateQueries({ queryKey: cashShiftKeys.all });
  };
  // A cancellation or reversal is checked by the server ("already ..."), so trying again is safe.
  const write = async (path: string, reason: string, done: string) => {
    try {
      await api.post(path, { reason });
      toast.success(done);
    } finally {
      refresh();
    }
  };

  return (
    <>
      <Section title="Account" description={<>As of <DayText day={a.as_of} long /></>}>
        <KeyValues
          columns={3}
          items={[
            {
              label: balance < 0n ? "The supplier owes the hospital" : "Owed to the supplier",
              value: <MoneyText amount={balance < 0n ? a.balance.replace("-", "") : a.balance} strong />,
            },
            {
              label: "Overdue",
              value: (
                <Box component="span" sx={overdue ? { color: "error.main", fontWeight: 500 } : undefined}>
                  <MoneyText amount={a.overdue} />
                </Box>
              ),
            },
            { label: "Invoiced", value: <MoneyText amount={a.invoiced} /> },
            { label: "Paid", value: <MoneyText amount={a.paid} /> },
            { label: "Credited for returns", value: <MoneyText amount={a.credited} /> },
          ]}
        />
      </Section>

      <Section title={`Invoices (${a.invoices.length})`} description="Payments and credits go to the oldest due date first.">
        {a.invoices.length === 0 ? (
          <Box component="p" sx={{ m: 0, typography: "body2", color: "text.muted" }}>
            No invoices recorded.
          </Box>
        ) : (
          <Table label="Supplier invoices">
            <THead>
              <tr>
                <TH>Invoice</TH>
                <TH>Dated</TH>
                <TH>Due</TH>
                <TH align="right">Amount</TH>
                <TH align="right">Still open</TH>
                {can("purchasing:bill") && (
                  <TH>
                    <Box component="span" sx={{ position: "absolute", left: -9999 }}>
                      Actions
                    </Box>
                  </TH>
                )}
              </tr>
            </THead>
            <TBody>
              {a.invoices.map((i) => {
                const off = !!i.cancellation;
                const mismatch = i.deliveries_value !== null && i.deliveries_value !== i.amount;
                return (
                  <TR key={i.id} muted={off}>
                    <TD>
                      <Box sx={off ? { textDecoration: "line-through" } : undefined}>
                        <Ident>{i.number}</Ident> <Box component="span" sx={{ color: "text.secondary" }}>their {i.invoice_number}</Box>
                      </Box>
                      <Box sx={{ typography: "caption", color: "text.secondary" }}>
                        {off ? (
                          <>Cancelled: {i.cancellation!.reason}</>
                        ) : i.deliveries.length ? (
                          <>For {i.deliveries.map((d) => d.number).join(", ")}</>
                        ) : (
                          "No deliveries named"
                        )}
                        {i.note && <> · {i.note}</>}
                      </Box>
                    </TD>
                    <TD>
                      <DayText day={i.invoice_date} />
                    </TD>
                    <TD>
                      <DayText day={i.due_date} />
                      {i.days_overdue > 0 && (
                        <Box sx={{ typography: "caption", color: "error.main", fontWeight: 500 }}>
                          {i.days_overdue} {i.days_overdue === 1 ? "day" : "days"} overdue
                        </Box>
                      )}
                    </TD>
                    <TD align="right">
                      <Box sx={off ? { textDecoration: "line-through" } : undefined}>
                        <MoneyText amount={i.amount} />
                      </Box>
                      {mismatch && !off && (
                        <Box sx={{ typography: "caption", color: "warning.dark", fontWeight: 500 }}>
                          deliveries <MoneyText amount={i.deliveries_value!} />
                        </Box>
                      )}
                    </TD>
                    <TD align="right">
                      <MoneyText amount={i.open_amount} />
                    </TD>
                    {can("purchasing:bill") && (
                      <TD>
                        {!off && (
                          <Button size="sm" variant="ghost" onClick={() => setCancelling(i)} aria-label={`Cancel invoice ${i.number}`}>
                            Cancel
                          </Button>
                        )}
                      </TD>
                    )}
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Section>

      <Section title={`Payments (${a.payments.length})`}>
        {a.payments.length === 0 ? (
          <Box component="p" sx={{ m: 0, typography: "body2", color: "text.muted" }}>
            Nothing paid yet.
          </Box>
        ) : (
          <Table label="Payments to the supplier">
            <THead>
              <tr>
                <TH>Payment</TH>
                <TH>Paid</TH>
                <TH>Method</TH>
                <TH align="right">Amount</TH>
                {can("purchasing:pay") && (
                  <TH>
                    <Box component="span" sx={{ position: "absolute", left: -9999 }}>
                      Actions
                    </Box>
                  </TH>
                )}
              </tr>
            </THead>
            <TBody>
              {a.payments.map((p) => (
                <TR key={p.id} muted={!!p.reversal}>
                  <TD>
                    <Box sx={p.reversal ? { textDecoration: "line-through" } : undefined}>
                      <Ident>{p.number}</Ident>
                    </Box>
                    {p.reversal && (
                      <Box sx={{ typography: "caption", color: "text.secondary" }}>
                        Reversed <DateTimeText iso={p.reversal.reversed_at} />: {p.reversal.reason}
                      </Box>
                    )}
                  </TD>
                  <TD>
                    <DateTimeText iso={p.paid_at} />
                    <Box sx={{ typography: "caption", color: "text.secondary" }}>by {p.paid_by.full_name}</Box>
                  </TD>
                  <TD>
                    {paymentMethodLabel[p.method]}
                    {p.reference && <Box sx={{ typography: "caption", color: "text.secondary" }}>{p.reference}</Box>}
                  </TD>
                  <TD align="right">
                    <Box sx={p.reversal ? { textDecoration: "line-through" } : undefined}>
                      <MoneyText amount={p.amount} />
                    </Box>
                  </TD>
                  {can("purchasing:pay") && (
                    <TD>
                      {!p.reversal && (
                        <Button size="sm" variant="ghost" onClick={() => setReversing(p)} aria-label={`Reverse payment ${p.number}`}>
                          Reverse
                        </Button>
                      )}
                    </TD>
                  )}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Section>

      {a.returns.length > 0 && (
        <Section title={`Returns (${a.returns.length})`}>
          <Table label="Stock returned to the supplier">
            <THead>
              <tr>
                <TH>Return</TH>
                <TH>Sent back</TH>
                <TH>What</TH>
                <TH align="right">Credit</TH>
              </tr>
            </THead>
            <TBody>
              {a.returns.map((r) => (
                <TR key={r.id}>
                  <TD>
                    <Ident>{r.number}</Ident>
                    <Box sx={{ typography: "caption", color: "text.secondary" }}>
                      {supplierReturnReasonLabel[r.reason]}
                      {r.note && <> · {r.note}</>}
                    </Box>
                  </TD>
                  <TD>
                    <DateTimeText iso={r.returned_at} />
                    <Box sx={{ typography: "caption", color: "text.secondary" }}>by {r.returned_by.full_name}</Box>
                  </TD>
                  <TD>
                    {r.lines.map((l) => (
                      <Box key={l.delivery_line_id} sx={{ typography: "body2" }}>
                        {qty(l.quantity)} {l.medicine.name} {l.medicine.strength}, batch {l.batch_number} ({l.delivery_number})
                      </Box>
                    ))}
                  </TD>
                  <TD align="right">
                    <MoneyText amount={r.credit} />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Section>
      )}

      <ReasonDialog
        open={!!cancelling}
        onOpenChange={(v) => !v && setCancelling(null)}
        title={cancelling ? `Cancel invoice ${cancelling.number}?` : ""}
        consequence="It stops counting towards what the supplier is owed, and its deliveries and number are free for the corrected one. Payments already made stay."
        confirmLabel="Cancel invoice"
        cancelLabel="Keep it"
        onConfirm={(reason) => write(`/supplier-invoices/${cancelling!.id}/cancel`, reason, `Invoice ${cancelling!.number} cancelled`)}
      />
      <ReasonDialog
        open={!!reversing}
        onOpenChange={(v) => !v && setReversing(null)}
        title={reversing ? `Reverse payment ${reversing.number}?` : ""}
        consequence={reversing ? <ReversalConsequence payment={reversing} supplier={a.supplier.name} /> : null}
        label="Why (a bounced cheque, a wrong entry)"
        confirmLabel="Reverse payment"
        onConfirm={(reason) => write(`/supplier-payments/${reversing!.id}/reversal`, reason, `Payment ${reversing!.number} reversed`)}
      />
    </>
  );
}
