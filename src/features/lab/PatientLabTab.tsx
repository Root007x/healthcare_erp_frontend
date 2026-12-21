"use client";

import { useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { Button, EmptyState, ErrorNotice, LoadingBlock, Section } from "@/components/ui";
import { usePatientLabOrders } from "./api";
import { LostWriteNotice } from "@/components/orders/LostWriteNotice";
import { LabOrders } from "./LabOrders";
import { OrderTestsDialog } from "./OrderTestsDialog";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";

/**
 * The chart's lab tab (guide 3.0): the patient's orders newest first, with the results
 * this reader may see (clinicians: verified; the lab: the latest; the front desk:
 * none). The front desk orders tests here from an outside doctor's request.
 */
export function PatientLabTab({ patientId, patientName }: { patientId: string; patientName: string }) {
  const { can } = useAuth();
  const orders = usePatientLabOrders(patientId);
  const [ordering, setOrdering] = useState(false);
  const [lost, setLost] = useState(false);

  return (
    <Section
      title="Lab tests"
      description="Clinicians see results once the lab has verified them. Every view is recorded."
      actions={
        can("lab:order") ? (
          <Button icon={<AddRounded sx={{ fontSize: 16 }} />} onClick={() => setOrdering(true)}>
            Order from an outside request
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
        <ErrorNotice error={orders.error} onRetry={() => orders.refetch()} />
      ) : !orders.data ? (
        <LoadingBlock label="Loading lab orders" />
      ) : orders.data.length === 0 ? (
        <EmptyState title="No lab tests">Doctors order tests from the consultation; outside requests are ordered here.</EmptyState>
      ) : (
        <LabOrders orders={orders.data} patientId={patientId} />
      )}
      {ordering && (
        <OrderTestsDialog
          target={{ kind: "patient" }}
          patientId={patientId}
          patientName={patientName}
          onClose={() => setOrdering(false)}
          onLost={() => setLost(true)}
        />
      )}
    </Section>
  );
}
