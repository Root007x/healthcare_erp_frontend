"use client";

import { useState } from "react";
import { Can } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  ButtonLink,
  Checkbox,
  DateInput,
  EmptyState,
  ErrorNotice,
  Field,
  LoadingBlock,
  PageHeader,
  Pagination,
  Toolbar,
  fieldAria,
} from "@/components/ui";
import { useOffset, useSearchParamState } from "@/lib/hooks";
import { isValidDay } from "@/lib/time";
import { useInvoices } from "./api";
import { BillingPatientPicker } from "./BillingPatientPicker";
import Box from "@mui/material/Box";
import { InvoiceTable } from "./InvoiceTable";
import { PatientFilter } from "./PatientFilter";
import ReceiptLongRounded from "@mui/icons-material/ReceiptLongRounded";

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
              icon={<ReceiptLongRounded sx={{ fontSize: 16 }} />}
            >
              New invoice
            </ButtonLink>
          </Can>
        }
      />

      <Toolbar>
        {/* pb-5 and pb-7.5: line up with the date fields, whose day-in-words line sits under the box. */}
        <PatientFilter patientId={patientId} onClear={() => setPatientId(null, { offset: null })} picking={picking} onPicking={setPicking} />
        <Field label="Issued from" htmlFor="issued-from">
          <DateInput
            {...fieldAria("issued-from")}
            value={from}
            min="1900-01-01"
            max="2999-12-31"
            onChange={(e) => setFrom(e.target.value || null, { offset: null })}
            sx={{ width: "176px" }}
          />
        </Field>
        <Field label="Issued to" htmlFor="issued-to" error={rangeError ?? undefined}>
          <DateInput
            {...fieldAria("issued-to", rangeError ?? undefined)}
            value={to}
            min={from || "1900-01-01"}
            max="2999-12-31"
            onChange={(e) => setTo(e.target.value || null, { offset: null })}
            sx={{ width: "176px" }}
          />
        </Field>
        <Box sx={{ pb: 3.75 }}>
          <Checkbox
            label="Include void invoices"
            checked={includeVoid}
            onChange={(e) => setVoid(e.target.checked ? "1" : null, { offset: null })}
          />
        </Box>
      </Toolbar>

      {picking && !patientId && (
        <Box sx={{ mb: 2.5 }}>
          <BillingPatientPicker
            autoFocus
            label="Find a patient to filter by"
            onPick={(p) => {
              setPicking(false);
              setPatientId(p.id, { offset: null });
            }}
          />
        </Box>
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
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          <InvoiceTable rows={data.items} showPatient={!patientId} />
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="invoices" />
        </Box>
      )}
    </>
  );
}
