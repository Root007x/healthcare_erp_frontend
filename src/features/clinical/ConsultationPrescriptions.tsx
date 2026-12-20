"use client";

import { useState } from "react";
import type { Prescription } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Button, ButtonLink, ErrorNotice, LoadingBlock, Section, OverriddenWarnings } from "@/components/ui";
import { useConsultationPrescriptions } from "./api";
import { PrescribeDialog, type PrescribingPatient } from "./PrescribeDialog";
import {
  CancelPrescriptionDialog,
  PrescriptionItemsTable,
  PrescriptionMeta,
  PrescriptionStatusMark,
  useDialogTarget,
} from "./shared";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";

/** Prescriptions on this consultation, oldest first (guide 3.8). */
export function ConsultationPrescriptions({
  consultationId,
  patient,
  canPrescribe,
}: {
  consultationId: string;
  patient: PrescribingPatient;
  /** The appointment's doctor, the consultation's author, with prescriptions:write and medicines:read. */
  canPrescribe: boolean;
}) {
  const { user, can } = useAuth();
  const { data, error, refetch } = useConsultationPrescriptions(consultationId);
  const [prescribing, setPrescribing] = useState(false);
  const cancel = useDialogTarget<Prescription>();

  return (
    <Section
      title="Prescriptions"
      actions={
        canPrescribe ? (
          <Button icon={<AddRounded sx={{ fontSize: 16 }} aria-hidden />} onClick={() => setPrescribing(true)}>
            Prescribe
          </Button>
        ) : undefined
      }
    >
      {error ? (
        <ErrorNotice compact error={error} onRetry={() => refetch()} />
      ) : !data ? (
        <LoadingBlock label="Loading prescriptions" sx={{ py: 3 }} />
      ) : data.length === 0 ? (
        <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
          No prescriptions on this consultation.
        </Box>
      ) : (
        <Box component="ol" sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
          {data.map((p, i) => {
            const mayCancel =
              p.status === "active" && can("prescriptions:write") && !!user && p.issued_by.id === user.id;
            return (
              <Box
                component="li"
                key={p.id}
                sx={{
                  borderTop: 1,
                  borderColor: "divider",
                  pt: 2,
                  "&:first-of-type": { borderTop: 0, pt: 0 },
                  color: p.status === "cancelled" ? "text.muted" : undefined,
                }}
              >
                <Box
                  sx={{
                    mb: 1,
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "flex-start",
                    justifyContent: "space-between",
                    gap: 1,
                  }}
                >
                  <div>
                    <Box
                      component="h3"
                      sx={{
                        display: "flex",
                        flexWrap: "wrap",
                        alignItems: "center",
                        columnGap: 1.5,
                        fontWeight: 500,
                        color: "text.primary",
                      }}
                    >
                      Prescription {i + 1}
                      <PrescriptionStatusMark status={p.status} />
                    </Box>
                    <PrescriptionMeta prescription={p} />
                  </div>
                  <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
                    {mayCancel && (
                      <Button size="sm" variant="quiet-danger" onClick={() => cancel.open(p)}>
                        Cancel prescription
                      </Button>
                    )}
                    <ButtonLink size="sm" href={`/prescriptions/${p.id}`}>
                      Open to print
                    </ButtonLink>
                  </Box>
                </Box>
                <PrescriptionItemsTable items={p.items} />
                <Box sx={{ mt: 1, "&:empty": { display: "none" } }}>
                  <OverriddenWarnings reason={p.override_reason} warnings={p.overridden_warnings} />
                </Box>
                {p.notes && (
                  <Box
                    component="p"
                    sx={{
                      mt: 1,
                      whiteSpace: "pre-wrap",
                      fontSize: "0.875rem",
                      lineHeight: "1.3rem",
                      color: "text.secondary",
                    }}
                  >
                    Notes: {p.notes}
                  </Box>
                )}
              </Box>
            );
          })}
        </Box>
      )}

      {prescribing && (
        <PrescribeDialog consultationId={consultationId} patient={patient} onClose={() => setPrescribing(false)} />
      )}
      {cancel.target && <CancelPrescriptionDialog prescription={cancel.target} {...cancel.props} />}
    </Section>
  );
}
