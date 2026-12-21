"use client";

import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  ButtonLink,
  DayText,
  EmptyState,
  ErrorNotice,
  LoadingBlock,
  PageHeader,
  Pagination,
  PatientIdentity,
  Section,
} from "@/components/ui";
import { MyShiftBar } from "@/features/cash-shifts/MyShift";
import { useHospitalToday, useOffset, useSearchParamState } from "@/lib/hooks";
import { useBillingPatient, useInvoices } from "./api";
import { BalanceSummary } from "./BalanceSummary";
import { BillingPatientPicker } from "./BillingPatientPicker";
import Box from "@mui/material/Box";
import { InvoiceTable } from "./InvoiceTable";
import ReceiptLongRounded from "@mui/icons-material/ReceiptLongRounded";

const LIMIT = 25;

export function BillingDeskPage() {
  return (
    <Guard all={["billing:read"]}>
      <Desk />
    </Guard>
  );
}

function Desk() {
  const [patientId, setPatientId] = useSearchParamState("patient");

  return (
    <>
      <PageHeader
        title="Billing desk"
        description="Find the patient, see what they owe, take payment or issue a new invoice."
      />

      <MyShiftBar />

      <Section title={patientId ? undefined : "Find a patient"} sx={{ mb: 3 }}>
        {patientId ? (
          <SelectedPatient patientId={patientId} onChange={() => setPatientId(null)} />
        ) : (
          <BillingPatientPicker autoFocus onPick={(p) => setPatientId(p.id)} />
        )}
      </Section>

      <TodaysInvoices />
    </>
  );
}

function SelectedPatient({ patientId, onChange }: { patientId: string; onChange: () => void }) {
  const { can } = useAuth();
  const { data: patient, error, refetch } = useBillingPatient(patientId);

  return (
    <div>
      <Box
        sx={{
          mb: 2,
          display: "flex",
          flexWrap: "wrap",
          alignItems: "flex-end",
          justifyContent: "space-between",
          gap: 1.5,
          borderBottom: 1,
          borderColor: "divider",
          pb: 2,
        }}
      >
        <Box sx={{ minWidth: "0px" }}>
          {error ? (
            <ErrorNotice error={error} onRetry={() => refetch()} compact />
          ) : patient ? (
            <PatientIdentity patient={patient} size="lg" heading="h2" href={`/patients/${patient.id}`} />
          ) : can("patients:read") ? (
            <LoadingBlock label="Loading the patient" sx={{ py: 1 }} />
          ) : (
            <Box component="p" sx={{ fontWeight: 500 }}>
              Selected patient
            </Box>
          )}
        </Box>
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
          <Button onClick={onChange}>Change patient</Button>
          <ButtonLink href={`/billing/invoices?patient=${patientId}`}>All their invoices</ButtonLink>
          {can("billing:collect") && (
            <ButtonLink
              href={`/billing/invoices/new?patient=${patientId}`}
              variant="primary"
              icon={<ReceiptLongRounded sx={{ fontSize: 16 }} />}
            >
              New invoice
            </ButtonLink>
          )}
        </Box>
      </Box>
      <BalanceSummary patientId={patientId} />
    </div>
  );
}

function TodaysInvoices() {
  const today = useHospitalToday();
  const [offset, setOffset] = useOffset("today_offset");
  const { data, error, isPending, isFetching, refetch } = useInvoices({
    issued_from: today,
    issued_to: today,
    offset,
    limit: LIMIT,
  });

  return (
    <Section
      title="Today's invoices"
      description={<DayText day={today} long />}
      actions={
        <ButtonLink href={`/billing/invoices?from=${today}&to=${today}`} size="sm" variant="ghost">
          Open in the invoice list
        </ButtonLink>
      }
    >
      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Loading today's invoices" />
      ) : data.items.length === 0 ? (
        <EmptyState title="No invoices issued today yet" sx={{ py: 4 }} />
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          <InvoiceTable rows={data.items} dense />
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="invoices" />
        </Box>
      )}
    </Section>
  );
}
