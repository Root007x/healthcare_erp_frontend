"use client";

import { useState } from "react";
import { LostWriteNotice } from "@/components/orders/LostWriteNotice";
import { Button, ErrorNotice, LoadingBlock, Section } from "@/components/ui";
import { usePatientImagingOrders } from "./api";
import { ImagingOrders } from "./ImagingOrders";
import { OrderExamsDialog } from "./OrderExamsDialog";
import Box from "@mui/material/Box";
import SensorOccupiedRounded from "@mui/icons-material/SensorOccupiedRounded";

/**
 * Imaging ordered from this consultation (guide 3.16): the consultation's doctor and
 * author orders it (`imaging:order`); reports appear once a doctor signs them.
 */
export function ConsultationImagingOrders({
  consultationId,
  patientId,
  patientName,
  canOrder,
}: {
  consultationId: string;
  patientId: string;
  patientName: string;
  /** The appointment's doctor, the consultation's author, with imaging:order. */
  canOrder: boolean;
}) {
  const orders = usePatientImagingOrders(patientId);
  const [ordering, setOrdering] = useState(false);
  const [lost, setLost] = useState(false);
  const mine = orders.data?.filter((o) => o.consultation_id === consultationId) ?? [];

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
          No imaging ordered from this consultation.
        </Box>
      ) : (
        <ImagingOrders orders={mine} patientId={patientId} />
      )}
      {ordering && (
        <OrderExamsDialog
          target={{ kind: "consultation", consultationId }}
          patientId={patientId}
          patientName={patientName}
          onClose={() => setOrdering(false)}
          onLost={() => setLost(true)}
        />
      )}
    </Section>
  );
}
