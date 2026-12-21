"use client";

import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/api/client";
import type { LabOrder, LabOrderItem } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { PdfButton } from "@/components/print/PdfButton";
import { Button, Notice, ReasonDialog } from "@/components/ui";
import { invalidateLab } from "./api";
import { BillOrderDialog } from "./BillOrderDialog";
import { LabOrderCard } from "./LabOrderCard";
import Box from "@mui/material/Box";

/** "May have been saved" after a lost connection: reload, then let the person check. */
export function LostWriteNotice({ what, onDismiss }: { what: string; onDismiss: () => void }) {
  return (
    <Notice
      tone="caution"
      title={`We couldn't confirm ${what}`}
      action={
        <Button size="sm" variant="ghost" onClick={onDismiss}>
          Dismiss
        </Button>
      }
    >
      The connection dropped before the hospital&apos;s system answered. The list has been reloaded: check it before trying
      again, so nothing is done twice.
    </Notice>
  );
}

/**
 * A patient's lab orders with what each reader may do on them (guide 3.0): bill an
 * unbilled order (`billing:collect`), cancel a test until it has results (`lab:order` or
 * `lab:process`), print the report of verified results.
 */
export function LabOrders({
  orders,
  patientId,
  extraItemActions,
}: {
  orders: LabOrder[];
  patientId: string;
  /** More buttons per test (the lab's worklist adds its own). */
  extraItemActions?: (order: LabOrder, item: LabOrderItem) => ReactNode;
}) {
  const { can, canAny } = useAuth();
  const qc = useQueryClient();
  const [billing, setBilling] = useState<LabOrder | null>(null);
  const [cancelling, setCancelling] = useState<{ order: LabOrder; item: LabOrderItem } | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const mayBill = can("billing:collect");
  const mayCancel = canAny("lab:order", "lab:process");
  const mayPrint = canAny("lab:read", "lab:process", "lab:verify");
  const readsInvoices = can("billing:read");

  const cancel = async (reason: string) => {
    if (!cancelling) return;
    await api.post(`/lab-orders/${cancelling.order.id}/items/${cancelling.item.id}/cancel`, { reason });
    void invalidateLab(qc, patientId);
    toast.success(`${cancelling.item.lab_test.name} cancelled`, {
      description: cancelling.order.invoice ? "If it was paid for, refund it on the invoice." : undefined,
    });
    setCancelling(null);
  };

  return (
    <>
      {lost && <LostWriteNotice what={lost} onDismiss={() => setLost(null)} />}
      <Box sx={{ "& > :not(:last-child)": { mb: 2 }, ...(lost ? { mt: 2 } : {}) }}>
        {orders.map((o) => {
          const unbilled = (!o.invoice || o.invoice.status === "void") && o.items.some((i) => i.status !== "cancelled");
          const anyVerified = o.items.some((i) => i.status === "verified" || i.result?.verification);
          return (
            <LabOrderCard
              key={o.id}
              order={o}
              invoiceHref={readsInvoices && o.invoice ? `/billing/invoices/${o.invoice.id}` : null}
              actions={
                <>
                  {mayBill && unbilled && (
                    <Button variant="primary" size="sm" onClick={() => setBilling(o)}>
                      Bill order
                    </Button>
                  )}
                  {mayPrint && (
                    <PdfButton path={`/lab-orders/${o.id}/pdf`} filename={`${o.number}.pdf`} disabledReason={anyVerified ? null : "No verified results to print yet"}>
                      Print report
                    </PdfButton>
                  )}
                </>
              }
              itemActions={(item) => (
                <>
                  {extraItemActions?.(o, item)}
                  {mayCancel && (item.status === "ordered" || item.status === "collected") && (
                    <Button size="sm" variant="ghost" onClick={() => setCancelling({ order: o, item })} aria-label={`Cancel ${item.lab_test.name}`}>
                      Cancel test
                    </Button>
                  )}
                </>
              )}
            />
          );
        })}
      </Box>
      {billing && (
        <BillOrderDialog
          path={`/lab-orders/${billing.id}`}
          number={billing.number}
          what="tests"
          onDone={() => {
            void invalidateLab(qc, patientId);
            setBilling(null);
          }}
          onLost={() => {
            void invalidateLab(qc, patientId);
            setLost(`${billing.number} was billed`);
          }}
          onClose={() => setBilling(null)}
        />
      )}
      <ReasonDialog
        open={!!cancelling}
        onOpenChange={(o) => !o && setCancelling(null)}
        title={cancelling ? `Cancel ${cancelling.item.lab_test.name} on ${cancelling.order.number}?` : "Cancel test"}
        consequence={
          <>
            It stays on the order, marked cancelled, and can&apos;t be undone: order it again if it is needed after all.
            {cancelling?.order.invoice ? " Money already paid for it is refunded on the invoice." : ""}
          </>
        }
        label="Why it is cancelled"
        confirmLabel="Cancel test"
        cancelLabel="Keep it"
        onConfirm={cancel}
      />
    </>
  );
}
