"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { CreditKind } from "@/api/types";
import { Guard } from "@/components/shell/Guard";
import {
  Checkbox,
  DateInput,
  DateTimeText,
  EmptyState,
  ErrorNotice,
  Field,
  Ident,
  LoadingBlock,
  MoneyText,
  PageHeader,
  Pagination,
  Person,
  Select,
  StatusMark,
  Table,
  TBody,
  TD,
  TH,
  THead,
  Toolbar,
  TR,
  fieldAria,
} from "@/components/ui";
import { useOffset, useSearchParamState } from "@/lib/hooks";
import { creditKindLabel } from "@/lib/labels";
import { isValidDay } from "@/lib/time";
import { useCreditNotes } from "./api";
import { BillingPatientPicker } from "./BillingPatientPicker";
import { PatientFilter } from "./PatientFilter";
import Box from "@mui/material/Box";

const LIMIT = 50;
const KINDS: CreditKind[] = ["correction", "discount", "written_off"];
const validDay = (v: string) => (isValidDay(v) ? v : undefined);

/** Who lowered which bill, by how much and why (guide 3.9, `GET /credit-notes`). */
export function CreditNotesPage() {
  return (
    <Guard all={["billing:read"]}>
      <CreditNotes />
    </Guard>
  );
}

function CreditNotes() {
  const router = useRouter();
  const [patientId, setPatientId] = useSearchParamState("patient");
  const [picking, setPicking] = useState(false);
  const [kindParam, setKind] = useSearchParamState("kind");
  const [from, setFrom] = useSearchParamState("from");
  const [to, setTo] = useSearchParamState("to");
  const [cancelledParam, setCancelled] = useSearchParamState("cancelled");
  const [offset, setOffset] = useOffset();
  const kind = (KINDS as string[]).includes(kindParam) ? (kindParam as CreditKind) : "";
  const issuedFrom = validDay(from);
  const issuedTo = validDay(to);
  const withCancelled = cancelledParam === "1";
  const rangeError = issuedFrom && issuedTo && issuedFrom > issuedTo ? "The start day is after the end day." : null;
  const { data, error, isPending, isFetching, refetch } = useCreditNotes(
    { patient_id: patientId || undefined, kind, issued_from: issuedFrom, issued_to: issuedTo, include_cancelled: withCancelled, offset, limit: LIMIT },
    { enabled: !rangeError },
  );

  return (
    <>
      <PageHeader
        title="Credit notes"
        description="Bills lowered after they were issued, newest first. Each was made by someone who didn't handle the bill."
      />
      <Toolbar>
        <PatientFilter patientId={patientId} onClear={() => setPatientId(null, { offset: null })} picking={picking} onPicking={setPicking} />
        <Field label="Kind" htmlFor="cn-filter-kind">
          <Select
            {...fieldAria("cn-filter-kind")}
            value={kind}
            onChange={(e) => setKind(e.target.value || null, { offset: null })}
            sx={{ width: "176px" }}
          >
            <option value="">Every kind</option>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {creditKindLabel[k]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Issued from" htmlFor="cn-from">
          <DateInput
            {...fieldAria("cn-from")}
            value={from}
            min="1900-01-01"
            max="2999-12-31"
            onChange={(e) => setFrom(e.target.value || null, { offset: null })}
            sx={{ width: "176px" }}
          />
        </Field>
        <Field label="Issued to" htmlFor="cn-to" error={rangeError ?? undefined}>
          <DateInput
            {...fieldAria("cn-to", rangeError ?? undefined)}
            value={to}
            min={from || "1900-01-01"}
            max="2999-12-31"
            onChange={(e) => setTo(e.target.value || null, { offset: null })}
            sx={{ width: "176px" }}
          />
        </Field>
        <Box sx={{ pb: 3.75 }}>
          <Checkbox
            label="Include cancelled ones"
            checked={withCancelled}
            onChange={(e) => setCancelled(e.target.checked ? "1" : null, { offset: null })}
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
        <LoadingBlock label="Loading credit notes" />
      ) : data.items.length === 0 ? (
        <EmptyState title="No credit notes match">Bills lowered after issuing appear here.</EmptyState>
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          <Table label="Credit notes">
            <THead>
              <tr>
                <TH>Number</TH>
                <TH>Invoice</TH>
                <TH>Patient</TH>
                <TH>Kind</TH>
                <TH>Reason</TH>
                <TH>Issued</TH>
                <TH align="right">Amount</TH>
              </tr>
            </THead>
            <TBody>
              {data.items.map((n) => (
                <TR key={n.id} muted={!!n.cancellation} onClick={() => router.push(`/billing/invoices/${n.invoice_id}`)}>
                  <TD>
                    <Ident>{n.number}</Ident>
                    {n.cancellation && (
                      <Box sx={{ mt: 0.5 }}>
                        <StatusMark tone="muted">Cancelled</StatusMark>
                      </Box>
                    )}
                  </TD>
                  <TD>
                    <Ident>{n.invoice_number}</Ident>
                  </TD>
                  <TD>
                    {n.patient.full_name} <Ident sx={{ color: "text.secondary" }}>{n.patient.patient_number}</Ident>
                  </TD>
                  <TD>{creditKindLabel[n.kind]}</TD>
                  <TD sx={{ maxWidth: 320 }}>{n.reason}</TD>
                  <TD>
                    <DateTimeText iso={n.issued_at} />
                    <Box sx={{ typography: "caption", color: "text.muted" }}>
                      <Person person={n.issued_by} />
                    </Box>
                  </TD>
                  <TD align="right">
                    <MoneyText amount={n.amount} />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="credit notes" />
        </Box>
      )}
    </>
  );
}
