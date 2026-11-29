"use client";

import { useState } from "react";
import { ReceiptText, X } from "lucide-react";
import { Can } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  ButtonLink,
  Checkbox,
  DateInput,
  EmptyState,
  ErrorNotice,
  Field,
  Ident,
  LoadingBlock,
  PageHeader,
  Pagination,
  Toolbar,
  fieldAria,
} from "@/components/ui";
import { useOffset, useSearchParamState } from "@/lib/hooks";
import { isValidDay } from "@/lib/time";
import { useBillingPatient, useInvoices } from "./api";
import { BillingPatientPicker } from "./BillingPatientPicker";
import { InvoiceTable } from "./InvoiceTable";

const LIMIT = 50;
const validDay = (v: string) => (isValidDay(v) ? v : undefined);

export function InvoicesPage() {
  return (
    <Guard all={["billing:read"]}>
      <Invoices />
    </Guard>
  );
}

function Invoices() {
  const [patientId, setPatientId] = useSearchParamState("patient");
  const [from, setFrom] = useSearchParamState("from");
  const [to, setTo] = useSearchParamState("to");
  const [voidParam, setVoid] = useSearchParamState("void");
  const [offset, setOffset] = useOffset();
  const [picking, setPicking] = useState(false);
  const includeVoid = voidParam === "1";

  const issuedFrom = validDay(from);
  const issuedTo = validDay(to);
  const rangeError = issuedFrom && issuedTo && issuedFrom > issuedTo ? "The start day is after the end day." : null;

  const { data, error, isPending, isFetching, refetch } = useInvoices(
    {
      patient_id: patientId || undefined,
      issued_from: issuedFrom,
      issued_to: issuedTo,
      include_void: includeVoid,
      offset,
      limit: LIMIT,
    },
    { enabled: !rangeError },
  );
  const patient = useBillingPatient(patientId || undefined);
  const filtered = !!(patientId || issuedFrom || issuedTo);

  return (
    <>
      <PageHeader
        title="Invoices"
        description="Newest first. Void invoices are hidden unless you include them."
        actions={
          <Can perm="billing:collect">
            <ButtonLink
              href={patientId ? `/billing/invoices/new?patient=${patientId}` : "/billing/invoices/new"}
              variant="primary"
              icon={<ReceiptText className="size-4" />}
            >
              New invoice
            </ButtonLink>
          </Can>
        }
      />

      <Toolbar>
        {/* pb-5 and pb-7.5: line up with the date fields, whose day-in-words line sits under the box. */}
        <div className="min-w-0 pb-5">
          <p className="mb-1.5 text-sm font-semibold text-ink">Patient</p>
          {patientId ? (
            <div className="flex h-10 items-center gap-2 rounded-md border border-rule-strong bg-surface pl-3 pr-1">
              {patient.data ? (
                <span className="text-sm">
                  <span className="font-semibold">{patient.data.full_name}</span>{" "}
                  <Ident className="text-ink-2">{patient.data.patient_number}</Ident>
                </span>
              ) : (
                <span className="text-sm text-ink-2">One patient</span>
              )}
              <button
                type="button"
                onClick={() => setPatientId(null, { offset: null })}
                className="rounded p-1.5 text-ink-3 hover:bg-paper-2 hover:text-ink"
                aria-label="Show every patient"
              >
                <X className="size-4" />
              </button>
            </div>
          ) : (
            <Button onClick={() => setPicking((v) => !v)} aria-expanded={picking}>
              {picking ? "Close the patient search" : "Every patient: choose one"}
            </Button>
          )}
        </div>
        <Field label="Issued from" htmlFor="issued-from">
          <DateInput
            {...fieldAria("issued-from")}
            value={from}
            min="1900-01-01"
            max="2999-12-31"
            onChange={(e) => setFrom(e.target.value || null, { offset: null })}
            className="w-44"
          />
        </Field>
        <Field label="Issued to" htmlFor="issued-to" error={rangeError ?? undefined}>
          <DateInput
            {...fieldAria("issued-to", rangeError ?? undefined)}
            value={to}
            min={from || "1900-01-01"}
            max="2999-12-31"
            onChange={(e) => setTo(e.target.value || null, { offset: null })}
            className="w-44"
          />
        </Field>
        <div className="pb-7.5">
          <Checkbox
            label="Include void invoices"
            checked={includeVoid}
            onChange={(e) => setVoid(e.target.checked ? "1" : null, { offset: null })}
          />
        </div>
      </Toolbar>

      {picking && !patientId && (
        <div className="mb-5">
          <BillingPatientPicker
            autoFocus
            label="Find a patient to filter by"
            onPick={(p) => {
              setPicking(false);
              setPatientId(p.id, { offset: null });
            }}
          />
        </div>
      )}

      {rangeError ? null : error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Loading invoices" />
      ) : data.items.length === 0 ? (
        <EmptyState title={filtered ? "No invoices match these filters" : "No invoices yet"}>
          {filtered ? "Widen the dates or clear the patient." : "Issued invoices appear here, newest first."}
        </EmptyState>
      ) : (
        <div className={isFetching ? "opacity-70 transition-opacity" : undefined}>
          <InvoiceTable rows={data.items} showPatient={!patientId} />
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="invoices" />
        </div>
      )}
    </>
  );
}
