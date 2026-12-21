"use client";

import { useState } from "react";
import { Button, ErrorNotice, LoadingBlock, Section } from "@/components/ui";
import { usePatientLabOrders } from "./api";
import { LostWriteNotice } from "@/components/orders/LostWriteNotice";
import { LabOrders } from "./LabOrders";
import { OrderTestsDialog } from "./OrderTestsDialog";
import Box from "@mui/material/Box";
import ScienceRounded from "@mui/icons-material/ScienceRounded";

/**
 * Lab tests ordered from this consultation (guide 3.0): the consultation's doctor and
 * author orders them (`lab:order`); results appear once the lab verifies them.
 */
export function ConsultationLabOrders({
  consultationId,
  patientId,
  patientName,
  canOrder,
}: {
  consultationId: string;
  patientId: string;
  patientName: string;
  /** The appointment's doctor, the consultation's author, with lab:order. */
  canOrder: boolean;
}) {
  const orders = usePatientLabOrders(patientId);
  const [ordering, setOrdering] = useState(false);
  const [lost, setLost] = useState(false);
  const mine = orders.data?.filter((o) => o.consultation_id === consultationId) ?? [];

  return (
    <Section
      title="Lab tests"
      actions={
        canOrder ? (
          <Button icon={<ScienceRounded sx={{ fontSize: 16 }} aria-hidden />} onClick={() => setOrdering(true)}>
            Order tests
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
        <LoadingBlock label="Loading lab tests" sx={{ py: 3 }} />
      ) : mine.length === 0 ? (
        <Box component="p" sx={{ m: 0, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
          No tests ordered from this consultation.
        </Box>
      ) : (
        <LabOrders orders={mine} patientId={patientId} />
      )}
      {ordering && (
        <OrderTestsDialog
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
