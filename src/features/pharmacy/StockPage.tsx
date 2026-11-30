"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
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
  StockStatusMark,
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
import { pharmacyKeys, useExpiring, useLowStock, useStock } from "./api";
import { ExpiryMark, MedicineName, qty } from "./shared";
import Box from "@mui/material/Box";
import RefreshRounded from "@mui/icons-material/RefreshRounded";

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
            <Button onClick={refresh} loading={refreshing} icon={<RefreshRounded sx={{ fontSize: 16 }} aria-hidden />}>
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
        sx={{ mb: 2.5, maxWidth: "448px" }}
      />
      {data.length === 0 ? (
        <EmptyState title="No active medicines yet">
          Medicines added to the catalogue appear here with their stock.
        </EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState title={`No medicine matches “${q}”`}>Check the spelling, or try the generic name.</EmptyState>
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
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
                    <Box
                      component={Link}
                      href={`/pharmacy/medicines/${r.medicine.id}`}
                      sx={{ "&:hover": { textDecoration: "underline" } }}
                    >
                      <MedicineName medicine={r.medicine} />
                    </Box>
                  </TD>
                  <TD align="right">{qty(r.usable)}</TD>
                  <TD align="right" sx={{ color: r.expired > 0 ? "error.main" : "text.muted" }}>
                    {qty(r.expired)}
                  </TD>
                  <TD>
                    {r.next_expiry ? (
                      <Box component="span" sx={{ display: "flex", flexDirection: "column", gap: 0.25 }}>
                        <DayText day={r.next_expiry} />
                        <ExpiryMark expiryDate={r.next_expiry} today={today} sx={{ fontSize: "0.78rem" }} />
                      </Box>
                    ) : (
                      <Box component="span" sx={{ color: "text.muted" }}>
                        –
                      </Box>
                    )}
                  </TD>
                  <TD align="right">{qty(r.reorder_level)}</TD>
                  <TD>
                    <StockStatusMark row={r} />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Box component="p" sx={{ pt: 1.5, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
            {rows.length === data.length ? `${data.length} medicines` : `${rows.length} of ${data.length} medicines`}
          </Box>
        </Box>
      )}
    </>
  );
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
    <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
      <Box component="p" sx={{ mb: 1, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
        Usable units at or below the reorder level. Expired units don&apos;t count.
      </Box>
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
                <Box
                  component={Link}
                  href={`/pharmacy/medicines/${r.medicine.id}`}
                  sx={{ "&:hover": { textDecoration: "underline" } }}
                >
                  <MedicineName medicine={r.medicine} />
                </Box>
              </TD>
              <TD align="right">{qty(r.usable)}</TD>
              <TD align="right">{qty(r.reorder_level)}</TD>
              <TD align="right">{qty(Math.max(0, r.reorder_level - r.usable))}</TD>
              <TD>
                <DayText day={r.next_expiry} />
              </TD>
              <TD>
                <StockStatusMark row={r} only={["out", "low"]} />
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </Box>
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
      <Box
        component="form"
        sx={{ mb: 2.5, display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 1.5 }}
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
          sx={{ width: "224px" }}
        >
          <Input
            {...fieldAria("expiring-days", draftError, true)}
            inputMode="numeric"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={apply}
          />
        </Field>
        {/* Top-aligned: level with the box under the label, whatever the hint wraps to. */}
        <Button type="submit" sx={{ mt: 3.25 }}>
          Show
        </Button>
      </Box>

      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Checking expiry dates" />
      ) : data.length === 0 ? (
        <EmptyState title={days === 0 ? "No expired stock on the shelves" : `Nothing expires in the next ${days} days`}>
          Only batches that still hold units are listed.
        </EmptyState>
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          <Box component="p" sx={{ mb: 1, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
            Batches with units on hand, earliest expiry first. A batch is expired on its expiry date.
          </Box>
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
                .sort((x, y) => x.batch.expiry_date.localeCompare(y.batch.expiry_date))
                .map(({ batch: b, days_left: left }) => {
                  return (
                    <TR key={b.id} onClick={() => router.push(`/pharmacy/batches/${b.id}`)}>
                      <TD>
                        <Box
                          component={Link}
                          href={`/pharmacy/medicines/${b.medicine.id}`}
                          sx={{ "&:hover": { textDecoration: "underline" } }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <MedicineName medicine={b.medicine} generic={false} />
                        </Box>
                      </TD>
                      <TD>
                        <Box
                          component={Link}
                          href={`/pharmacy/batches/${b.id}`}
                          sx={{ "&:hover": { textDecoration: "underline" } }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Ident>{b.batch_number}</Ident>
                        </Box>
                      </TD>
                      <TD>
                        <DayText day={b.expiry_date} />
                      </TD>
                      <TD>
                        <ExpiryMark
                          expiryDate={b.expiry_date}
                          today={today}
                          daysLeft={left}
                          warnWithin={Math.max(days, 1)}
                        />
                      </TD>
                      <TD align="right">{qty(b.quantity_on_hand)}</TD>
                      <TD sx={{ color: "text.secondary" }}>
                        {b.supplier ?? (
                          <Box component="span" sx={{ color: "text.muted" }}>
                            –
                          </Box>
                        )}
                      </TD>
                    </TR>
                  );
                })}
            </TBody>
          </Table>
        </Box>
      )}
    </>
  );
}
