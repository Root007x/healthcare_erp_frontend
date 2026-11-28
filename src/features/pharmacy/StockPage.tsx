"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { RotateCw } from "lucide-react";
import type { StockRow } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  ButtonLink,
  DayText,
  EmptyState,
  ErrorNotice,
  Field,
  Ident,
  Input,
  LoadingBlock,
  PageHeader,
  SearchInput,
  StatusMark,
  Tab,
  TabList,
  TabPanel,
  Table,
  Tabs,
  TBody,
  TD,
  TH,
  THead,
  TR,
  fieldAria,
} from "@/components/ui";
import { useDebounced, useHospitalToday, useSearchParamState } from "@/lib/hooks";
import { daysBetween } from "@/lib/time";
import { pharmacyKeys, useExpiring, useLowStock, useStock } from "./api";
import { ExpiryMark, MedicineName, qty } from "./shared";

const DEFAULT_DAYS = 90;
const VIEWS = ["stock", "low", "expiring"] as const;
type View = (typeof VIEWS)[number];

export function StockPage() {
  return (
    <Guard all={["pharmacy:read"]}>
      <Stock />
    </Guard>
  );
}

function Stock() {
  const qc = useQueryClient();
  const { can } = useAuth();
  const [rawView, setView] = useSearchParamState("view", "stock");
  const view: View = (VIEWS as readonly string[]).includes(rawView) ? (rawView as View) : "stock";
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await qc.refetchQueries({ queryKey: pharmacyKeys.all, type: "active" });
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Stock"
        description="Usable units exclude expired batches. Lists don't update on their own: refresh to see the latest counts."
        actions={
          <>
            <Button onClick={refresh} loading={refreshing} icon={<RotateCw className="size-4" aria-hidden />}>
              Refresh
            </Button>
            {can("pharmacy:dispense") && (
              <ButtonLink href="/pharmacy/dispense" variant="primary">
                Dispense a prescription
              </ButtonLink>
            )}
          </>
        }
      />
      <Tabs value={view} onValueChange={(v) => setView(v)}>
        <TabList label="Stock views">
          <Tab value="stock">All stock</Tab>
          <Tab value="low">Low stock</Tab>
          <Tab value="expiring">Expiring</Tab>
        </TabList>
        <TabPanel value="stock">{view === "stock" && <AllStock />}</TabPanel>
        <TabPanel value="low">{view === "low" && <LowStock />}</TabPanel>
        <TabPanel value="expiring">{view === "expiring" && <Expiring />}</TabPanel>
      </Tabs>
    </>
  );
}

/* ------------------------------------------------------------- all stock */

function matches(row: StockRow, q: string) {
  if (!q) return true;
  const m = row.medicine;
  const hay = [m.name, m.generic_name, m.strength, m.form].filter(Boolean).join(" ").toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .every((word) => hay.includes(word));
}

function AllStock() {
  const router = useRouter();
  const today = useHospitalToday();
  const { data, error, isPending, isFetching, refetch } = useStock();
  const [draft, setDraft] = useState("");
  const q = useDebounced(draft.trim(), 150);

  const rows = useMemo(() => (data ?? []).filter((r) => matches(r, q)), [data, q]);

  if (error) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (isPending) return <LoadingBlock label="Counting stock" />;

  return (
    <>
      <SearchInput
        label="Filter medicines"
        value={draft}
        onChange={setDraft}
        placeholder="Name, generic name or strength"
        className="mb-5 max-w-md"
      />
      {data.length === 0 ? (
        <EmptyState title="No active medicines yet">
          Medicines added to the catalogue appear here with their stock.
        </EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState title={`No medicine matches “${q}”`}>Check the spelling, or try the generic name.</EmptyState>
      ) : (
        <div className={isFetching ? "opacity-70 transition-opacity" : undefined}>
          <Table>
            <THead>
              <tr>
                <TH>Medicine</TH>
                <TH align="right">Usable</TH>
                <TH align="right">Expired</TH>
                <TH>Next expiry</TH>
                <TH align="right">Reorder level</TH>
                <TH>Status</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.medicine.id} onClick={() => router.push(`/pharmacy/medicines/${r.medicine.id}`)}>
                  <TD>
                    <Link href={`/pharmacy/medicines/${r.medicine.id}`} className="hover:underline">
                      <MedicineName medicine={r.medicine} />
                    </Link>
                  </TD>
                  <TD align="right">{qty(r.usable)}</TD>
                  <TD align="right" className={r.expired > 0 ? "text-alert" : "text-ink-3"}>
                    {qty(r.expired)}
                  </TD>
                  <TD>
                    {r.next_expiry ? (
                      <span className="flex flex-col gap-0.5">
                        <DayText day={r.next_expiry} />
                        <ExpiryMark expiryDate={r.next_expiry} today={today} className="text-xs" />
                      </span>
                    ) : (
                      <span className="text-ink-3">–</span>
                    )}
                  </TD>
                  <TD align="right">{qty(r.reorder_level)}</TD>
                  <TD>
                    <StockStatus row={r} />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <p className="pt-3 text-sm text-ink-3">
            {rows.length === data.length
              ? `${data.length} medicines`
              : `${rows.length} of ${data.length} medicines`}
          </p>
        </div>
      )}
    </>
  );
}

function StockStatus({ row }: { row: StockRow }) {
  const marks = [];
  if (row.usable === 0) marks.push(<StatusMark key="out" tone="alert">Out of stock</StatusMark>);
  else if (row.low) marks.push(<StatusMark key="low" tone="caution">Low</StatusMark>);
  if (row.expired > 0) marks.push(<StatusMark key="exp" tone="alert">Expired units on shelf</StatusMark>);
  if (marks.length === 0) return <StatusMark tone="scrub">In stock</StatusMark>;
  return <span className="flex flex-col gap-1">{marks}</span>;
}

/* ------------------------------------------------------------- low stock */

function LowStock() {
  const router = useRouter();
  const { data, error, isPending, isFetching, refetch } = useLowStock();

  if (error) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (isPending) return <LoadingBlock label="Checking reorder levels" />;
  if (data.length === 0) {
    return (
      <EmptyState title="Nothing is low">
        Every active medicine has more usable units than its reorder level.
      </EmptyState>
    );
  }

  return (
    <div className={isFetching ? "opacity-70 transition-opacity" : undefined}>
      <p className="mb-2 text-sm text-ink-3">Usable units at or below the reorder level. Expired units don&apos;t count.</p>
      <Table>
        <THead>
          <tr>
            <TH>Medicine</TH>
            <TH align="right">Usable</TH>
            <TH align="right">Reorder level</TH>
            <TH align="right">Short by</TH>
            <TH>Next expiry</TH>
            <TH>Status</TH>
          </tr>
        </THead>
        <TBody>
          {data.map((r) => (
            <TR key={r.medicine.id} onClick={() => router.push(`/pharmacy/medicines/${r.medicine.id}`)}>
              <TD>
                <Link href={`/pharmacy/medicines/${r.medicine.id}`} className="hover:underline">
                  <MedicineName medicine={r.medicine} />
                </Link>
              </TD>
              <TD align="right">{qty(r.usable)}</TD>
              <TD align="right">{qty(r.reorder_level)}</TD>
              <TD align="right">{qty(Math.max(0, r.reorder_level - r.usable))}</TD>
              <TD>
                <DayText day={r.next_expiry} />
              </TD>
              <TD>
                {r.usable === 0 ? (
                  <StatusMark tone="alert">Out of stock</StatusMark>
                ) : (
                  <StatusMark tone="caution">Low</StatusMark>
                )}
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </div>
  );
}

/* -------------------------------------------------------------- expiring */

function Expiring() {
  const router = useRouter();
  const today = useHospitalToday();
  const [daysParam, setDaysParam] = useSearchParamState("days", String(DEFAULT_DAYS));
  const [draft, setDraft] = useState(daysParam);
  const parsed = /^\d{1,3}$/.test(draft.trim()) ? Number(draft.trim()) : NaN;
  const draftError = Number.isNaN(parsed) || parsed > 730 ? "A whole number of days from 0 to 730." : undefined;
  const days = /^\d{1,3}$/.test(daysParam) && Number(daysParam) <= 730 ? Number(daysParam) : DEFAULT_DAYS;

  const { data, error, isPending, isFetching, refetch } = useExpiring(days);

  const apply = () => {
    if (!draftError) setDaysParam(String(parsed));
  };

  return (
    <>
      <form
        className="mb-5 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
        noValidate
      >
        <Field
          label="Expiring within (days)"
          htmlFor="expiring-days"
          error={draftError}
          hint="0 shows only batches that have already expired."
          className="w-56"
        >
          <Input
            {...fieldAria("expiring-days", draftError, true)}
            inputMode="numeric"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={apply}
          />
        </Field>
        <Button type="submit" className="mb-[1.375rem]">
          Show
        </Button>
      </form>

      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Checking expiry dates" />
      ) : data.length === 0 ? (
        <EmptyState title={days === 0 ? "No expired stock on the shelves" : `Nothing expires in the next ${days} days`}>
          Only batches that still hold units are listed.
        </EmptyState>
      ) : (
        <div className={isFetching ? "opacity-70 transition-opacity" : undefined}>
          <p className="mb-2 text-sm text-ink-3">
            Batches with units on hand, earliest expiry first. A batch is expired on its expiry date.
          </p>
          <Table>
            <THead>
              <tr>
                <TH>Medicine</TH>
                <TH>Batch</TH>
                <TH>Expiry date</TH>
                <TH>Status</TH>
                <TH align="right">On hand</TH>
                <TH>Supplier</TH>
              </tr>
            </THead>
            <TBody>
              {[...data]
                .sort((a, b) => a.expiry_date.localeCompare(b.expiry_date))
                .map((b) => {
                  const left = typeof b.days_left === "number" ? b.days_left : daysBetween(today, b.expiry_date);
                  return (
                    <TR key={b.id} onClick={() => router.push(`/pharmacy/batches/${b.id}`)}>
                      <TD>
                        <Link
                          href={`/pharmacy/medicines/${b.medicine.id}`}
                          className="hover:underline"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <MedicineName medicine={b.medicine} generic={false} />
                        </Link>
                      </TD>
                      <TD>
                        <Link href={`/pharmacy/batches/${b.id}`} className="hover:underline" onClick={(e) => e.stopPropagation()}>
                          <Ident>{b.batch_number}</Ident>
                        </Link>
                      </TD>
                      <TD>
                        <DayText day={b.expiry_date} />
                      </TD>
                      <TD>
                        <ExpiryMark expiryDate={b.expiry_date} today={today} daysLeft={left} warnWithin={Math.max(days, 1)} />
                      </TD>
                      <TD align="right">{qty(b.quantity_on_hand)}</TD>
                      <TD className="text-ink-2">{b.supplier ?? <span className="text-ink-3">–</span>}</TD>
                    </TR>
                  );
                })}
            </TBody>
          </Table>
        </div>
      )}
    </>
  );
}
