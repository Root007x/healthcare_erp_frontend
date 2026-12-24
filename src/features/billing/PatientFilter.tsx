"use client";

import { Button, Ident } from "@/components/ui";
import { useBillingPatient } from "./api";
import Box from "@mui/material/Box";
import CloseRounded from "@mui/icons-material/CloseRounded";

/** One patient's rows only. The search itself (`BillingPatientPicker`) opens under the toolbar. */
export function PatientFilter({
  patientId,
  onClear,
  picking,
  onPicking,
}: {
  patientId: string;
  onClear: () => void;
  picking: boolean;
  onPicking: (open: boolean) => void;
}) {
  const patient = useBillingPatient(patientId || undefined);
  return (
    <Box sx={{ minWidth: "0px", pb: 2.5 }}>
      <Box
        component="p"
        sx={{ mb: 0.75, fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500, color: "text.primary" }}
      >
        Patient
      </Box>
      {patientId ? (
        <Box
          sx={{
            display: "flex",
            height: "40px",
            alignItems: "center",
            gap: 1,
            borderRadius: "4px",
            border: 1,
            borderColor: "outline.strong",
            bgcolor: "background.paper",
            pl: 1.5,
            pr: 0.5,
          }}
        >
          {patient.data ? (
            <Box component="span" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem" }}>
              <Box component="span" sx={{ fontWeight: 500 }}>
                {patient.data.full_name}
              </Box>{" "}
              <Ident sx={{ color: "text.secondary" }}>{patient.data.patient_number}</Ident>
            </Box>
          ) : (
            <Box component="span" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
              One patient
            </Box>
          )}
          <Box
            component="button"
            type="button"
            onClick={onClear}
            sx={{
              borderRadius: "4px",
              p: 0.75,
              color: "text.muted",
              "&:hover": { bgcolor: "surfaces.high", color: "text.primary" },
            }}
            aria-label="Show every patient"
          >
            <CloseRounded sx={{ fontSize: 16 }} />
          </Box>
        </Box>
      ) : (
        <Button onClick={() => onPicking(!picking)} aria-expanded={picking}>
          {picking ? "Close the patient search" : "Every patient: choose one"}
        </Button>
      )}
    </Box>
  );
}
