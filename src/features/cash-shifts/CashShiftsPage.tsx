"use client";

import { useRouter } from "next/navigation";
import { useAllUsers } from "@/api/lookups";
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
import { isValidDay } from "@/lib/time";
import { useCashShifts } from "./api";
import { Difference } from "./ShiftDialogs";
import Box from "@mui/material/Box";

const LIMIT = 50;
const validDay = (v: string) => (isValidDay(v) ? v : undefined);

/** Every cashier's shifts with their differences (guide 3.9, `cash_shifts:manage`). */
export function CashShiftsPage() {
  return (
    <Guard all={["cash_shifts:manage"]}>
      <Shifts />
    </Guard>
  );
}

function Shifts() {
  const router = useRouter();
  const [cashierId, setCashierId] = useSearchParamState("cashier");
  const users = useAllUsers();
  const [openParam, setOpen] = useSearchParamState("open");
  const [from, setFrom] = useSearchParamState("from");
  const [to, setTo] = useSearchParamState("to");
  const [offset, setOffset] = useOffset();
  const openOnly = openParam === "1";
  const dateFrom = validDay(from);
  const dateTo = validDay(to);
  const rangeError = dateFrom && dateTo && dateFrom > dateTo ? "The start day is after the end day." : null;

  const { data, error, isPending, isFetching, refetch } = useCashShifts(
    { cashier_id: cashierId || undefined, open: openOnly || undefined, date_from: dateFrom, date_to: dateTo, offset, limit: LIMIT },
    { enabled: !rangeError },
  );

  // Without `users:read` there is no list of accounts: offer the cashiers on this page.
  const cashiers = new Map<string, string>();
  for (const u of users.data ?? []) cashiers.set(u.id, u.full_name || u.email);
  for (const s of data?.items ?? []) if (!cashiers.has(s.cashier.id)) cashiers.set(s.cashier.id, s.cashier.full_name ?? "Unnamed account");
  if (cashierId && !cashiers.has(cashierId)) cashiers.set(cashierId, "One cashier");

  return (
    <>
      <PageHeader
        title="Cash shifts"
        description="Every cashier's drawer, newest first, with how far each count was off. Open a shift to see its cash lines or close it for a cashier who left."
      />
      <Toolbar>
        <Field label="Cashier" htmlFor="shifts-cashier">
          <Select
            {...fieldAria("shifts-cashier")}
            value={cashierId}
            onChange={(e) => setCashierId(e.target.value || null, { offset: null })}
            sx={{ width: "208px" }}
          >
            <option value="">Every cashier</option>
            {[...cashiers].map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Opened from" htmlFor="shifts-from">
          <DateInput
            {...fieldAria("shifts-from")}
            value={from}
            min="1900-01-01"
            max="2999-12-31"
            onChange={(e) => setFrom(e.target.value || null, { offset: null })}
            sx={{ width: "176px" }}
          />
        </Field>
        <Field label="Opened to" htmlFor="shifts-to" error={rangeError ?? undefined}>
          <DateInput
            {...fieldAria("shifts-to", rangeError ?? undefined)}
            value={to}
            min={from || "1900-01-01"}
            max="2999-12-31"
            onChange={(e) => setTo(e.target.value || null, { offset: null })}
            sx={{ width: "176px" }}
          />
        </Field>
        <Box sx={{ pb: 3.75 }}>
          <Checkbox
            label="Only shifts still open"
            checked={openOnly}
            onChange={(e) => setOpen(e.target.checked ? "1" : null, { offset: null })}
          />
        </Box>
      </Toolbar>

      {rangeError ? null : error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Loading cash shifts" />
      ) : data.items.length === 0 ? (
        <EmptyState title={openOnly ? "No shift is open" : "No cash shifts match"}>
          {openOnly ? "Every drawer has been counted." : cashierId ? "Widen the dates or choose another cashier." : "Widen the dates."}
        </EmptyState>
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          <Table label="Cash shifts">
            <THead>
              <tr>
                <TH>Shift</TH>
                <TH>Cashier</TH>
                <TH>Opened</TH>
                <TH>Status</TH>
                <TH align="right">Should hold</TH>
                <TH align="right">Counted</TH>
                <TH align="right">Difference</TH>
              </tr>
            </THead>
            <TBody>
              {data.items.map((s) => (
                <TR key={s.id} onClick={() => router.push(`/billing/shifts/${s.id}`)}>
                  <TD>
                    <Ident>{s.number}</Ident>
                  </TD>
                  <TD>
                    <Person person={s.cashier} />
                  </TD>
                  <TD>
                    <DateTimeText iso={s.opened_at} />
                  </TD>
                  <TD>{s.is_open ? <StatusMark tone="calm">Open</StatusMark> : <StatusMark tone="muted">Closed</StatusMark>}</TD>
                  <TD align="right">
                    <MoneyText amount={s.expected} />
                  </TD>
                  <TD align="right">
                    <MoneyText amount={s.counted} />
                  </TD>
                  <TD align="right">
                    <Difference amount={s.difference} />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="shifts" />
        </Box>
      )}
    </>
  );
}
