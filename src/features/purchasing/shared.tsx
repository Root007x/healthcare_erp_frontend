"use client";

import type { PurchaseOrderStatus, PurchaseOrderSummary } from "@/api/types";
import { StatusMark, type Tone } from "@/components/ui";
import { purchaseOrderStatusLabel } from "@/lib/labels";

const tone: Record<PurchaseOrderStatus, Tone> = {
  draft: "neutral",
  submitted: "caution",
  approved: "calm",
  closed: "muted",
  cancelled: "muted",
};

/** An order's state; an approved one says whether its goods are still arriving. */
export function OrderStatus({ order }: { order: Pick<PurchaseOrderSummary, "status" | "fully_received"> }) {
  if (order.status === "approved") {
    return order.fully_received ? (
      <StatusMark tone="scrub">All arrived</StatusMark>
    ) : (
      <StatusMark tone="calm">Approved, arriving</StatusMark>
    );
  }
  return <StatusMark tone={tone[order.status]}>{purchaseOrderStatusLabel[order.status]}</StatusMark>;
}
