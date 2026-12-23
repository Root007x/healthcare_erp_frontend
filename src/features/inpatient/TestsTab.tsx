"use client";

import type { Admission } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { ImagingOrdersSection } from "@/features/imaging/ImagingOrdersSection";
import { LabOrdersSection } from "@/features/lab/LabOrdersSection";
import Stack from "@mui/material/Stack";

/**
 * Lab tests and imaging of the stay (guide 3.15). Any doctor on the ward orders while the
 * patient is in and becomes the ordering doctor, told of abnormal results and urgent
 * findings; the bill lands on the stay's account.
 */
export function TestsTab({ admission }: { admission: Admission }) {
  const { can, doctorId } = useAuth();
  const orders = admission.status === "admitted" && !!doctorId;
  const from = { kind: "admission", admissionId: admission.id } as const;
  const { id, full_name } = admission.patient;
  return (
    <Stack spacing={2.5}>
      {can("lab:read") && <LabOrdersSection from={from} patientId={id} patientName={full_name} canOrder={orders && can("lab:order")} />}
      {can("imaging:read") && <ImagingOrdersSection from={from} patientId={id} patientName={full_name} canOrder={orders && can("imaging:order")} />}
    </Stack>
  );
}
