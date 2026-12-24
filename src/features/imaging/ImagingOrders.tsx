"use client";

import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/api/client";
import type { ImagingOrder, ImagingOrderItem } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { PdfButton } from "@/components/print/PdfButton";
import { Button, ReasonDialog } from "@/components/ui";
import { invalidateImaging } from "./api";
import { BillOrderDialog } from "@/components/orders/BillOrderDialog";
import { LostWriteNotice } from "@/components/orders/LostWriteNotice";
import { ImagingOrderCard } from "./ImagingOrderCard";
import { examLabel } from "./shared";
import Box from "@mui/material/Box";

/**
 * A patient's imaging orders with what each reader may do on them (guide 3.16): bill an
 * unbilled order (`billing:collect`), cancel an exam until it has a report
 * (`imaging:order` or `imaging:perform`), print the report of signed exams.
 */
export function ImagingOrders({
  orders,
  patientId,
  extraItemActions,
}: {
  orders: ImagingOrder[];
  patientId: string;
  /** More buttons per exam (imaging's order page adds its own). */
  extraItemActions?: (order: ImagingOrder, item: ImagingOrderItem) => ReactNode;
}) {
  const { can, canAny } = useAuth();
  const qc = useQueryClient();
  const [billing, setBilling] = useState<ImagingOrder | null>(null);
  const [cancelling, setCancelling] = useState<{ order: ImagingOrder; item: ImagingOrderItem } | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const mayBill = can("billing:collect");
  const mayCancel = canAny("imaging:order", "imaging:perform");
  const mayPrint = canAny("imaging:read", "imaging:perform", "imaging:report");
  const readsInvoices = can("billing:read");

  const cancel = async (reason: string) => {
    if (!cancelling) return;
    try {
      await api.post(`/imaging-orders/${cancelling.order.id}/items/${cancelling.item.id}/cancel`, { reason });
      toast.success(`${examLabel(cancelling.item.exam_name, cancelling.item.side)} cancelled`, {
        description: cancelling.order.invoice ? "If it was paid for, refund it on the invoice." : undefined,
      });
    } finally {
      // Also after an error: a lost answer may have saved it.
      void invalidateImaging(qc, patientId);
    }
    setCancelling(null);
  };

  return (
    <>
      {lost && <LostWriteNotice what={lost} onDismiss={() => setLost(null)} />}
      <Box sx={{ "& > :not(:last-child)": { mb: 2 }, ...(lost ? { mt: 2 } : {}) }}>
        {orders.map((o) => {
          const unbilled = (!o.invoice || o.invoice.status === "void") && o.items.some((i) => i.status !== "cancelled");
          const anySigned = o.items.some((i) => i.status === "signed" || i.report?.signature);
          return (
            <ImagingOrderCard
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
                    <PdfButton path={`/imaging-orders/${o.id}/pdf`} filename={`${o.number}.pdf`} disabledReason={anySigned ? null : "No signed report to print yet"}>
                      Print report
                    </PdfButton>
                  )}
                </>
              }
              itemActions={(item) => (
                <>
                  {extraItemActions?.(o, item)}
                  {mayCancel && (item.status === "ordered" || item.status === "performed") && (
                    <Button size="sm" variant="ghost" onClick={() => setCancelling({ order: o, item })} aria-label={`Cancel ${examLabel(item.exam_name, item.side)}`}>
                      Cancel exam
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
          path={`/imaging-orders/${billing.id}`}
          number={billing.number}
          what="exams"
          onDone={() => {
            void invalidateImaging(qc, patientId);
            setBilling(null);
          }}
          onLost={() => {
            void invalidateImaging(qc, patientId);
            setLost(`${billing.number} was billed`);
          }}
          onClose={() => setBilling(null)}
        />
      )}
      <ReasonDialog
        open={!!cancelling}
        onOpenChange={(o) => !o && setCancelling(null)}
        title={cancelling ? `Cancel ${examLabel(cancelling.item.exam_name, cancelling.item.side)} on ${cancelling.order.number}?` : "Cancel exam"}
        consequence={
          <>
            It stays on the order, marked cancelled, and can&apos;t be undone: order it again if it is needed after all.
            {cancelling?.order.invoice ? " Money already paid for it is refunded on the invoice." : ""}
          </>
        }
        label="Why it is cancelled"
        confirmLabel="Cancel exam"
        cancelLabel="Keep it"
        onConfirm={cancel}
      />
    </>
  );
}
