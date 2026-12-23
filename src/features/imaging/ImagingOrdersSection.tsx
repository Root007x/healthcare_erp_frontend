"use client";

import { useState } from "react";
import { LostWriteNotice } from "@/components/orders/LostWriteNotice";
import { Button, ErrorNotice, LoadingBlock, Section } from "@/components/ui";
import { usePatientImagingOrders } from "./api";
import { ImagingOrders } from "./ImagingOrders";
import { OrderExamsDialog, type ImagingOrderTarget } from "./OrderExamsDialog";
import Box from "@mui/material/Box";
import SensorOccupiedRounded from "@mui/icons-material/SensorOccupiedRounded";

/**
 * Imaging ordered from one consultation or during one stay (guide 3.15, 3.16): by the
 * consultation's doctor and author, or by any doctor on the ward (`imaging:order`);
 * reports appear once a doctor signs them.
 */
export function ImagingOrdersSection({
  from,
  patientId,
  patientName,
  canOrder,
}: {
  from: Exclude<ImagingOrderTarget, { kind: "patient" }>;
  patientId: string;
  patientName: string;
  /** See above, with the permission to order; on a stay, only while it is open. */
  canOrder: boolean;
}) {
  const orders = usePatientImagingOrders(patientId);
  const [ordering, setOrdering] = useState(false);
  const [lost, setLost] = useState(false);
  const mine = orders.data?.filter((o) => (from.kind === "consultation" ? o.consultation_id === from.consultationId : o.admission_id === from.admissionId)) ?? [];

  return (
    <Section
      title="Imaging"
      actions={
        canOrder ? (
          <Button icon={<SensorOccupiedRounded sx={{ fontSize: 16 }} aria-hidden />} onClick={() => setOrdering(true)}>
            Order imaging
          </Button>
        ) : undefined
      }
    >
      {lost && (
        <Box sx={{ mb: 2 }}>
          <LostWriteNotice what="the order was placed" onDismiss={() => setLost(false)} />
        </Box>
      )}
      {orders.error && !orders.data ? (
        <ErrorNotice compact error={orders.error} onRetry={() => orders.refetch()} />
      ) : !orders.data ? (
        <LoadingBlock label="Loading imaging" sx={{ py: 3 }} />
      ) : mine.length === 0 ? (
        <Box component="p" sx={{ m: 0, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
          No imaging ordered {from.kind === "consultation" ? "from this consultation" : "during this stay"}.
        </Box>
      ) : (
        <ImagingOrders orders={mine} patientId={patientId} />
      )}
      {ordering && (
        <OrderExamsDialog
          target={from}
          patientId={patientId}
          patientName={patientName}
          onClose={() => setOrdering(false)}
          onLost={() => setLost(true)}
        />
      )}
    </Section>
  );
}
