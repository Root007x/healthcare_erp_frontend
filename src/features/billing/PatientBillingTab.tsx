"use client";

import { useState } from "react";
import { ReceiptText } from "lucide-react";
import { Can } from "@/auth/AuthProvider";
import {
  ButtonLink,
  Checkbox,
  EmptyState,
  ErrorNotice,
  LoadingBlock,
  Pagination,
  Section,
} from "@/components/ui";
import { useInvoices } from "./api";
import { BalanceSummary } from "./BalanceSummary";
import { InvoiceTable } from "./InvoiceTable";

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
    <div className="space-y-5">
      <Section
        title="Balance"
        actions={
          <Can perm="billing:collect">
            <ButtonLink
              href={`/billing/invoices/new?patient=${patientId}`}
              variant="primary"
              size="sm"
              icon={<ReceiptText className="size-4" />}
            >
              New invoice
            </ButtonLink>
          </Can>
        }
      >
        <BalanceSummary patientId={patientId} />
      </Section>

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
          <EmptyState title="No invoices for this patient" className="py-8" />
        ) : (
          <div className={isFetching ? "opacity-70 transition-opacity" : undefined}>
            <InvoiceTable rows={data.items} showPatient={false} dense />
            <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="invoices" />
          </div>
        )}
      </Section>
    </div>
  );
}
