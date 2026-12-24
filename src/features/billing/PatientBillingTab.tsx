"use client";

import { useState } from "react";
import { Can } from "@/auth/AuthProvider";
import { ButtonLink, Checkbox, EmptyState, ErrorNotice, LoadingBlock, Pagination, Section } from "@/components/ui";
import { PoliciesSection } from "@/features/payers/PoliciesSection";
import { useInvoices } from "./api";
import { BalanceSummary } from "./BalanceSummary";
import Box from "@mui/material/Box";
import { InvoiceTable } from "./InvoiceTable";
import ReceiptLongRounded from "@mui/icons-material/ReceiptLongRounded";

const LIMIT = 20;

export function PatientBillingTab({ patientId }: { patientId: string }) {
  const [offset, setOffset] = useState(0);
  const [includeVoid, setIncludeVoid] = useState(false);
  const { data, error, isPending, isFetching, refetch } = useInvoices({
    patient_id: patientId,
    include_void: includeVoid,
    offset,
    limit: LIMIT,
  });

  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
      <Section
        title="Balance"
        actions={
          <Can perm="billing:collect">
            <ButtonLink
              href={`/billing/invoices/new?patient=${patientId}`}
              variant="primary"
              size="sm"
              icon={<ReceiptLongRounded sx={{ fontSize: 16 }} />}
            >
              New invoice
            </ButtonLink>
          </Can>
        }
      >
        <BalanceSummary patientId={patientId} />
      </Section>

      <Can perm="payers:read">
        <PoliciesSection patientId={patientId} />
      </Can>

      <Section
        title="Invoices"
        actions={
          <Checkbox
            label="Show void invoices"
            checked={includeVoid}
            onChange={(e) => {
              setIncludeVoid(e.target.checked);
              setOffset(0);
            }}
          />
        }
      >
        {error ? (
          <ErrorNotice error={error} onRetry={() => refetch()} />
        ) : isPending ? (
          <LoadingBlock label="Loading invoices" />
        ) : data.items.length === 0 ? (
          <EmptyState title="No invoices for this patient" sx={{ py: 4 }} />
        ) : (
          <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
            <InvoiceTable rows={data.items} showPatient={false} dense />
            <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="invoices" />
          </Box>
        )}
      </Section>
    </Box>
  );
}
