"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { PdfButton } from "@/components/print/PdfButton";
import { Guard } from "@/components/shell/Guard";
import {
  OverriddenWarnings,
  Button,
  ButtonLink,
  DateTimeText,
  ErrorNotice,
  Ident,
  LoadingBlock,
  Notice,
  Person,
  Section,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { config } from "@/config";
import { useDispensingStatus, usePrescription } from "@/api/prescriptions";
import { isForbidden } from "./api";
import { CancelPrescriptionDialog, DispensingTable, PrescriptionItemsTable, PrescriptionStatusMark } from "./shared";
import Box from "@mui/material/Box";
import MedicationRounded from "@mui/icons-material/MedicationRounded";

/**
 * The Print button opens the API's PDF; this is for someone printing the page itself. The
 * shell's sidebar and top bar aren't marked for print, so hide them while this page is open. Everything of ours that shouldn't print carries `print:hidden`.
 */
const PRINT_CSS = `
@media print {
  @page { margin: 14mm; }
  html, body { background: #fff !important; }
  body aside, body header.sticky, [data-sonner-toaster] { display: none !important; }
  main#main { max-width: none !important; padding: 0 !important; margin: 0 !important; }
}
`;

export function PrescriptionPage() {
  return (
    <Guard all={["prescriptions:read"]}>
      <PrescriptionView />
    </Guard>
  );
}

function PrescriptionView() {
  const { prescriptionId } = useParams<{ prescriptionId: string }>();
  const { user, can, canAll } = useAuth();
  const { data: rx, error, refetch } = usePrescription(prescriptionId);
  const showDispensing = canAll("pharmacy:read", "prescriptions:read");
  const dispensing = useDispensingStatus(prescriptionId, showDispensing);
  const [cancelOpen, setCancelOpen] = useState(false);

  if (error) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!rx) return <LoadingBlock label="Loading the prescription" />;

  const cancelled = rx.status === "cancelled";
  const canCancel = !cancelled && can("prescriptions:write") && !!user && rx.issued_by.id === user.id;
  const canDispense = !cancelled && can("pharmacy:dispense");

  return (
    <>
      <style>{PRINT_CSS}</style>

      <Box
        sx={{
          mb: 2.5,
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 1.5,
          "@media print": { display: "none" },
        }}
      >
        {can("patients:read") ? (
          <Box
            component={Link}
            href={`/patients/${rx.patient.id}?tab=prescriptions`}
            sx={{
              fontSize: "0.875rem",
              lineHeight: "1.3rem",
              color: "text.secondary",
              "&:hover": { color: "text.primary" },
            }}
          >
            Back to {rx.patient.full_name}&rsquo;s chart
          </Box>
        ) : (
          <span />
        )}
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
          {canCancel && (
            <Button variant="quiet-danger" onClick={() => setCancelOpen(true)}>
              Cancel prescription
            </Button>
          )}
          {canDispense && (
            <ButtonLink href={`/pharmacy/dispense/${rx.id}`} icon={<MedicationRounded sx={{ fontSize: 16 }} />}>
              Dispense
            </ButtonLink>
          )}
          <PdfButton path={`/prescriptions/${rx.id}/pdf`} filename={`prescription-${rx.patient.patient_number}.pdf`} variant="primary">
            Print prescription
          </PdfButton>
          <PdfButton path={`/prescriptions/${rx.id}/pdf`} filename={`prescription-${rx.patient.patient_number}-a5.pdf`} query={{ paper: "a5" }}>
            Print on A5
          </PdfButton>
        </Box>
      </Box>

      <Box
        component="article"
        aria-labelledby="rx-title"
        sx={{
          borderRadius: "12px",
          border: 1,
          borderColor: "divider",
          bgcolor: "background.paper",
          px: { xs: 2.5, sm: 4 },
          py: 3,
          "@media print": { borderRadius: 0, border: 0, p: 0 },
        }}
      >
        <Box
          component="header"
          sx={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: 2,
            borderBottom: 1,
            borderColor: "outline.strong",
            pb: 2,
          }}
        >
          <div>
            <Box
              component="p"
              sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500, color: "text.secondary" }}
            >
              {config.hospitalName}
            </Box>
            <Box
              component="h1"
              id="rx-title"
              sx={{ mt: 0.25, fontSize: "1.75rem", lineHeight: "2.2rem", letterSpacing: "-0.01em", fontWeight: 500 }}
            >
              Prescription
            </Box>
            <Box component="p" sx={{ mt: 0.5, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
              Issued <DateTimeText iso={rx.issued_at} />
            </Box>
          </div>
          <Box sx={{ textAlign: "right" }}>
            <Box component="p" sx={{ fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
              Prescription ID
            </Box>
            <Ident copy sx={{ fontSize: "1.075rem", lineHeight: "1.5rem", fontWeight: 500, color: "text.primary" }}>
              {rx.id}
            </Ident>
            <Box sx={{ mt: 0.5, display: "flex", justifyContent: "flex-end" }}>
              <PrescriptionStatusMark status={rx.status} />
            </Box>
          </Box>
        </Box>

        {cancelled && rx.cancellation && (
          <Notice tone="alert" sx={{ mt: 2 }} title="Cancelled: this prescription can't be dispensed">
            Cancelled by <Person person={rx.cancellation.cancelled_by} /> on{" "}
            <DateTimeText iso={rx.cancellation.cancelled_at} />. Reason: {rx.cancellation.reason}
          </Notice>
        )}
        <Box sx={{ mt: 2, "&:empty": { display: "none" } }}>
          <OverriddenWarnings reason={rx.override_reason} warnings={rx.overridden_warnings} />
        </Box>

        <Box
          component="dl"
          sx={{
            mt: 2,
            display: "grid",
            columnGap: 4,
            rowGap: 1.5,
            gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" },
            "@media print": { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
          }}
        >
          <div>
            <Box component="dt" sx={{ fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
              Patient
            </Box>
            <Box component="dd" sx={{ mt: 0.25 }}>
              <Box component="span" sx={{ fontWeight: 500 }}>
                {rx.patient.full_name}
              </Box>{" "}
              <Ident sx={{ color: "text.secondary" }}>{rx.patient.patient_number}</Ident>
            </Box>
          </div>
          <div>
            <Box component="dt" sx={{ fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
              Doctor
            </Box>
            <Box component="dd" sx={{ mt: 0.25, fontWeight: 500 }}>
              {rx.doctor.full_name}
            </Box>
          </div>
        </Box>

        <Box sx={{ mt: 3 }}>
          <Box component="h2" sx={{ mb: 1, fontSize: "1.075rem", lineHeight: "1.5rem", fontWeight: 500 }}>
            Medicines
          </Box>
          <PrescriptionItemsTable items={rx.items} />
        </Box>

        {rx.notes && (
          <Box sx={{ mt: 2.5 }}>
            <Box
              component="h2"
              sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500, color: "text.secondary" }}
            >
              Notes
            </Box>
            <Box component="p" sx={{ mt: 0.5, whiteSpace: "pre-wrap", overflowWrap: "break-word" }}>
              {rx.notes}
            </Box>
          </Box>
        )}

        <Box
          component="footer"
          sx={{
            mt: 5,
            display: "none",
            alignItems: "flex-end",
            justifyContent: "space-between",
            gap: 4,
            "@media print": { display: "flex" },
          }}
        >
          <Box component="p" sx={{ fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
            Issued by <Person person={rx.issued_by} />. The pharmacy dispenses by the prescription ID above.
          </Box>
          <Box
            sx={{
              width: "224px",
              borderTop: 1,
              borderColor: "text.primary",
              pt: 0.5,
              textAlign: "center",
              fontSize: "0.78rem",
              lineHeight: "1.1rem",
              color: "text.secondary",
            }}
          >
            {rx.doctor.full_name}
          </Box>
        </Box>
      </Box>

      {showDispensing && (
        <Section title="Dispensing" sx={{ mt: 3, "@media print": { display: "none" } }}>
          {isForbidden(dispensing.error) ? (
            <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
              {(dispensing.error as Error).message}
            </Box>
          ) : dispensing.error ? (
            <ErrorNotice compact error={dispensing.error} onRetry={() => dispensing.refetch()} />
          ) : !dispensing.data ? (
            <LoadingBlock label="Loading dispensing status" sx={{ py: 3 }} />
          ) : (
            <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
              <DispensingTable status={dispensing.data} />
              {dispensing.data.dispensations.length > 0 && (
                <div>
                  <Box
                    component="h3"
                    sx={{ mb: 1, fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500, color: "text.secondary" }}
                  >
                    Handed over
                  </Box>
                  <Table>
                    <THead>
                      <tr>
                        <TH>When</TH>
                        <TH>By</TH>
                        <TH>Lines</TH>
                        <TH>Invoice</TH>
                      </tr>
                    </THead>
                    <TBody>
                      {dispensing.data.dispensations.map((d) => (
                        <TR key={d.id}>
                          <TD>
                            <DateTimeText iso={d.dispensed_at} />
                          </TD>
                          <TD>
                            <Person person={d.dispensed_by} />
                          </TD>
                          <TD>
                            <ul>
                              {d.items.map((l, i) => (
                                <li key={i}>
                                  {l.medicine.name}{" "}
                                  <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
                                    x {l.quantity}
                                  </Box>{" "}
                                  <Box component="span" sx={{ color: "text.muted" }}>
                                    batch <Ident>{l.batch_number}</Ident>
                                  </Box>
                                </li>
                              ))}
                            </ul>
                          </TD>
                          <TD>
                            {can("billing:read") ? (
                              <Box
                                component={Link}
                                href={`/billing/invoices/${d.invoice.id}`}
                                sx={{ color: "primary.main", "&:hover": { textDecoration: "underline" } }}
                              >
                                <Ident>{d.invoice.number}</Ident>
                              </Box>
                            ) : (
                              <Ident>{d.invoice.number}</Ident>
                            )}
                          </TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                </div>
              )}
            </Box>
          )}
        </Section>
      )}

      {canCancel && <CancelPrescriptionDialog prescription={rx} open={cancelOpen} onOpenChange={setCancelOpen} />}
    </>
  );
}
