"use client";

import { useState } from "react";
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
import Box from "@mui/material/Box";
import { InvoiceTable } from "./InvoiceTable";
import CloseRounded from "@mui/icons-material/CloseRounded";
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
              icon={<ReceiptLongRounded sx={{ fontSize: 16 }} />}
            >
              New invoice
            </ButtonLink>
          </Can>
        }
      />

      <Toolbar>
        {/* pb-5 and pb-7.5: line up with the date fields, whose day-in-words line sits under the box. */}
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
                onClick={() => setPatientId(null, { offset: null })}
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
            <Button onClick={() => setPicking((v) => !v)} aria-expanded={picking}>
              {picking ? "Close the patient search" : "Every patient: choose one"}
            </Button>
          )}
        </Box>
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
