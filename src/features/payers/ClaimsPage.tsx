"use client";

import { useRouter } from "next/navigation";
import { useAllPayers, useClaims } from "@/api/payers";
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
import { isValidDay } from "@/lib/time";
import { ClaimStatusMark } from "./claimBits";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";

const LIMIT = 50;
const validDay = (v: string) => (isValidDay(v) ? v : undefined);

/** What was billed to insurers and companies, newest first (guide 3.9, `GET /claims`). */
export function ClaimsPage() {
  return (
    <Guard all={["payers:read"]}>
      <Claims />
    </Guard>
  );
}

function Claims() {
  const router = useRouter();
  const payers = useAllPayers();
  const [payerId, setPayer] = useSearchParamState("payer");
  const [showParam, setShow] = useSearchParamState("show", "open");
  const [selfParam, setSelf] = useSearchParamState("self");
  const [from, setFrom] = useSearchParamState("from");
  const [to, setTo] = useSearchParamState("to");
  const [offset, setOffset] = useOffset();
  const openOnly = showParam !== "all";
  const claimedFrom = validDay(from);
  const claimedTo = validDay(to);
  const rangeError = claimedFrom && claimedTo && claimedFrom > claimedTo ? "The start day is after the end day." : null;
  const { data, error, isPending, isFetching, refetch } = useClaims(
    { payer_id: payerId, open_only: openOnly, self_approved_only: selfParam === "1", claimed_from: claimedFrom, claimed_to: claimedTo, offset, limit: LIMIT },
    { enabled: !rangeError },
  );

  return (
    <>
      <PageHeader title="Claims" description="Parts of patients' bills that an insurer or company was asked to pay, newest first." />
      <Toolbar>
        {/* Level with the date boxes, which keep a line below for the day in words. */}
        <Box sx={{ pb: 2.5 }}>
          <Field label="Insurer or company" htmlFor="cl-payer">
            <Select {...fieldAria("cl-payer")} value={payerId} onChange={(e) => setPayer(e.target.value || null, { offset: null })} sx={{ width: "224px" }}>
              <option value="">All of them</option>
              {payers.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.is_active ? "" : " (inactive)"}
                </option>
              ))}
            </Select>
          </Field>
        </Box>
        <Field label="Made from" htmlFor="cl-from">
          <DateInput {...fieldAria("cl-from")} value={from} min="1900-01-01" max="2999-12-31" onChange={(e) => setFrom(e.target.value || null, { offset: null })} sx={{ width: "176px" }} />
        </Field>
        <Field label="Made to" htmlFor="cl-to" error={rangeError ?? undefined}>
          <DateInput
            {...fieldAria("cl-to", rangeError ?? undefined)}
            value={to}
            min={from || "1900-01-01"}
            max="2999-12-31"
            onChange={(e) => setTo(e.target.value || null, { offset: null })}
            sx={{ width: "176px" }}
          />
        </Field>
        <Stack sx={{ pb: 1 }}>
          <Checkbox label="Only with money outstanding" checked={openOnly} onChange={(e) => setShow(e.target.checked ? null : "all", { offset: null })} />
          <Checkbox
            label="Only to review: policy set and claim made by one person"
            checked={selfParam === "1"}
            onChange={(e) => setSelf(e.target.checked ? "1" : null, { offset: null })}
          />
        </Stack>
      </Toolbar>

      {rangeError ? null : error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Loading claims" />
      ) : data.items.length === 0 ? (
        <EmptyState title="No claims match">
          {openOnly ? "No insurer or company owes anything here. Untick the box to see settled claims." : "Claims are made on an invoice, with “Bill the insurer”."}
        </EmptyState>
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          <Table label="Claims">
            <THead>
              <tr>
                <TH>Claim</TH>
                <TH>Insurer or company</TH>
                <TH>Patient</TH>
                <TH>Invoice</TH>
                <TH>Made</TH>
                <TH align="right">Billed</TH>
                <TH align="right">Outstanding</TH>
                <TH>Status</TH>
              </tr>
            </THead>
            <TBody>
              {data.items.map((c) => (
                <TR key={c.id} muted={c.status === "handed_back"} onClick={() => router.push(`/billing/claims/${c.id}`)}>
                  <TD>
                    <Ident>{c.number}</Ident>
                  </TD>
                  <TD>{c.payer.name}</TD>
                  <TD>
                    {c.patient.full_name} <Ident sx={{ color: "text.secondary" }}>{c.patient.patient_number}</Ident>
                  </TD>
                  <TD>
                    <Ident>{c.invoice.number}</Ident>
                  </TD>
                  <TD>
                    <DateTimeText iso={c.claimed_at} />
                    <Box sx={{ typography: "caption", color: "text.muted" }}>
                      <Person person={c.claimed_by} />
                      {c.policy_set_by_claimer && ", who also set the policy"}
                    </Box>
                  </TD>
                  <TD align="right">
                    <MoneyText amount={c.amount} />
                  </TD>
                  <TD align="right">
                    <MoneyText amount={c.outstanding} />
                  </TD>
                  <TD>
                    <ClaimStatusMark status={c.status} />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="claims" />
        </Box>
      )}
    </>
  );
}
