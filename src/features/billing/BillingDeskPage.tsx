"use client";

import Link from "next/link";
import { ReceiptText } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  ButtonLink,
  DayText,
  EmptyState,
  ErrorNotice,
  Ident,
  LoadingBlock,
  PageHeader,
  Pagination,
  Section,
} from "@/components/ui";
import { useHospitalToday, useOffset, useSearchParamState } from "@/lib/hooks";
import { useBillingPatient, useInvoices } from "./api";
import { BalanceSummary } from "./BalanceSummary";
import { BillingPatientPicker } from "./BillingPatientPicker";
import { InvoiceTable } from "./InvoiceTable";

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

      <Section title={patientId ? undefined : "Find a patient"} className="mb-6">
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
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3 border-b border-rule pb-4">
        <div className="min-w-0">
          {error ? (
            <ErrorNotice error={error} onRetry={() => refetch()} compact />
          ) : patient ? (
            <>
              <Ident copy className="text-ink-2">
                {patient.patient_number}
              </Ident>
              <h2 className="text-xl font-semibold">
                <Link href={`/patients/${patient.id}`} className="hover:underline">
                  {patient.full_name}
                </Link>
              </h2>
              <p className="text-sm text-ink-2 tabular">
                {[patient.age !== null ? `${patient.age} years` : null, patient.phone].filter(Boolean).join(" · ")}
              </p>
            </>
          ) : can("patients:read") ? (
            <LoadingBlock label="Loading the patient" className="py-2" />
          ) : (
            <p className="font-semibold">Selected patient</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={onChange}>Change patient</Button>
          <ButtonLink href={`/billing/invoices?patient=${patientId}`}>All their invoices</ButtonLink>
          {can("billing:collect") && (
            <ButtonLink
              href={`/billing/invoices/new?patient=${patientId}`}
              variant="primary"
              icon={<ReceiptText className="size-4" />}
            >
              New invoice
            </ButtonLink>
          )}
        </div>
      </div>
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
        <EmptyState title="No invoices issued today yet" className="py-8" />
      ) : (
        <div className={isFetching ? "opacity-70 transition-opacity" : undefined}>
          <InvoiceTable rows={data.items} dense />
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="invoices" />
        </div>
      )}
    </Section>
  );
}
