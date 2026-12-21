"use client";

import { useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { LostWriteNotice } from "@/components/orders/LostWriteNotice";
import { Button, EmptyState, ErrorNotice, LoadingBlock, Section } from "@/components/ui";
import { usePatientImagingOrders } from "./api";
import { ImagingOrders } from "./ImagingOrders";
import { OrderExamsDialog } from "./OrderExamsDialog";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";

/**
 * The chart's imaging tab (guide 3.16): the patient's orders newest first, with the
 * reports this reader may see (clinicians: signed; imaging staff: the latest; the front
 * desk: none). The front desk orders exams here from an outside doctor's request.
 */
export function PatientImagingTab({ patientId, patientName }: { patientId: string; patientName: string }) {
  const { can } = useAuth();
  const orders = usePatientImagingOrders(patientId);
  const [ordering, setOrdering] = useState(false);
  const [lost, setLost] = useState(false);

  return (
    <Section
      title="Imaging"
      description="Clinicians see a report once a doctor has signed it. Every view is recorded."
      actions={
        can("imaging:order") ? (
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
        <LoadingBlock label="Loading imaging orders" />
      ) : orders.data.length === 0 ? (
        <EmptyState title="No imaging">Doctors order exams from the consultation; outside requests are ordered here.</EmptyState>
      ) : (
        <ImagingOrders orders={orders.data} patientId={patientId} />
      )}
      {ordering && (
        <OrderExamsDialog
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
