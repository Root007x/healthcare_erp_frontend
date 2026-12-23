"use client";

import { useState } from "react";
import { Button, ErrorNotice, LoadingBlock, Section } from "@/components/ui";
import { usePatientLabOrders } from "./api";
import { LostWriteNotice } from "@/components/orders/LostWriteNotice";
import { LabOrders } from "./LabOrders";
import { OrderTestsDialog, type OrderTarget } from "./OrderTestsDialog";
import Box from "@mui/material/Box";
import ScienceRounded from "@mui/icons-material/ScienceRounded";

/**
 * Lab tests ordered from one consultation or during one stay (guide 3.0, 3.15): by the
 * consultation's doctor and author, or by any doctor on the ward (`lab:order`); results
 * appear once the lab verifies them.
 */
export function LabOrdersSection({
  from,
  patientId,
  patientName,
  canOrder,
}: {
  from: Exclude<OrderTarget, { kind: "patient" }>;
  patientId: string;
  patientName: string;
  /** See above, with the permission to order; on a stay, only while it is open. */
  canOrder: boolean;
}) {
  const orders = usePatientLabOrders(patientId);
  const [ordering, setOrdering] = useState(false);
  const [lost, setLost] = useState(false);
  const mine = orders.data?.filter((o) => (from.kind === "consultation" ? o.consultation_id === from.consultationId : o.admission_id === from.admissionId)) ?? [];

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
          No tests ordered {from.kind === "consultation" ? "from this consultation" : "during this stay"}.
        </Box>
      ) : (
        <LabOrders orders={mine} patientId={patientId} />
      )}
      {ordering && (
        <OrderTestsDialog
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
