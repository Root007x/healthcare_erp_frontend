"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { downloadFile } from "@/api/client";
import type { DuesReport } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  DayText,
  EmptyState,
  ErrorNotice,
  Field,
  FormError,
  Ident,
  KeyValues,
  LoadingBlock,
  MoneyText,
  PageHeader,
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
import { useSearchParamState } from "@/lib/hooks";
import { useDues } from "./api";
import Box from "@mui/material/Box";
import DownloadRounded from "@mui/icons-material/DownloadRounded";

const AGES = [
  { value: "", label: "Any age" },
  { value: "31", label: "Older than 30 days" },
  { value: "61", label: "Older than 60 days" },
  { value: "91", label: "Older than 90 days" },
] as const;

/**
 * Who owes the hospital money (guide 3.11, `GET /reports/dues`): everything unpaid as of
 * today, split by how old the invoices are. Not a period, not paged.
 */
export function DuesPage() {
  return (
    <Guard any={["billing:read", "reports:financial"]}>
      <Dues />
    </Guard>
  );
}

function Dues() {
  const router = useRouter();
  const { can } = useAuth();
  const [minDaysParam, setMinDays] = useSearchParamState("min_days");
  const [sortParam, setSort] = useSearchParamState("sort");
  const minDays = AGES.some((a) => a.value === minDaysParam) ? minDaysParam : "";
  const sort = sortParam === "oldest" ? "oldest" : "amount";
  const { data, error, isPending, isFetching, refetch } = useDues({ min_days: minDays ? Number(minDays) : undefined, sort });
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<unknown>(null);

  const download = async () => {
    setDownloading(true);
    setDownloadError(null);
    try {
      await downloadFile("/reports/dues", { min_days: minDays || undefined, sort, format: "csv" }, "dues.csv");
      toast("CSV downloaded");
    } catch (e) {
      setDownloadError(e);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Dues"
        description={
          data ? (
            <>
              Everything patients still owe as of <DayText day={data.as_of} long />, by the age of the invoices.
            </>
          ) : (
            "Everything patients still owe as of today, by the age of the invoices."
          )
        }
        actions={
          <Button icon={<DownloadRounded sx={{ fontSize: 16 }} />} onClick={download} loading={downloading}>
            Download CSV
          </Button>
        }
      />
      <FormError error={downloadError} sx={{ mb: 2 }} />

      <Toolbar>
        <Field label="Oldest unpaid invoice" htmlFor="dues-age">
          <Select
            {...fieldAria("dues-age")}
            value={minDays}
            onChange={(e) => setMinDays(e.target.value || null)}
            sx={{ width: "220px" }}
          >
            {AGES.map((a) => (
              <option key={a.value} value={a.value}>
                {a.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Order" htmlFor="dues-sort">
          <Select
            {...fieldAria("dues-sort")}
            value={sort}
            onChange={(e) => setSort(e.target.value === "oldest" ? "oldest" : null)}
            sx={{ width: "220px" }}
          >
            <option value="amount">Largest amount first</option>
            <option value="oldest">Oldest debt first</option>
          </Select>
        </Field>
      </Toolbar>

      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Adding up what is owed" />
      ) : data.rows.length === 0 ? (
        <EmptyState title={minDays ? "Nobody owes money that old" : "Nobody owes the hospital money"}>
          {minDays ? "Choose a shorter age to see newer dues." : "Every invoice is paid, covered or credited."}
        </EmptyState>
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          <Totals report={data} />
          <Table label="Dues by patient">
            <THead>
              <tr>
                <TH>Patient</TH>
                <TH>Phone</TH>
                <TH>Oldest unpaid</TH>
                <TH align="right">Invoices</TH>
                <TH align="right">0–30 days</TH>
                <TH align="right">31–60</TH>
                <TH align="right">61–90</TH>
                <TH align="right">Over 90</TH>
                <TH align="right">Owed</TH>
              </tr>
            </THead>
            <TBody>
              {data.rows.map((r) => (
                <TR
                  key={r.patient_id}
                  onClick={can("billing:read") ? () => router.push(`/billing?patient=${r.patient_id}`) : undefined}
                >
                  <TD>
                    <Box component="span" sx={{ fontWeight: 500 }}>
                      {r.full_name}
                    </Box>{" "}
                    <Ident sx={{ color: "text.secondary" }}>{r.patient_number}</Ident>
                  </TD>
                  <TD>{r.phone ?? <Box component="span" sx={{ color: "text.muted" }}>None</Box>}</TD>
                  <TD>
                    <DayText day={r.oldest_invoice_date} />
                    <Box sx={{ typography: "caption", color: r.days_outstanding > 90 ? "error.main" : "text.muted" }}>
                      {r.days_outstanding === 0 ? "today" : `${r.days_outstanding} days ago`}
                    </Box>
                  </TD>
                  <TD align="right">{r.open_invoices}</TD>
                  <TD align="right">
                    <Aged amount={r.current} currency={data.currency} />
                  </TD>
                  <TD align="right">
                    <Aged amount={r.days_31_60} currency={data.currency} />
                  </TD>
                  <TD align="right">
                    <Aged amount={r.days_61_90} currency={data.currency} />
                  </TD>
                  <TD align="right">
                    <Aged amount={r.over_90} currency={data.currency} />
                  </TD>
                  <TD align="right">
                    <MoneyText amount={r.outstanding} currency={data.currency} strong owed />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Box>
      )}
    </>
  );
}

/** Zero buckets fade so the old money stands out. */
function Aged({ amount, currency }: { amount: string; currency: string }) {
  return <MoneyText amount={amount} currency={currency} sx={/^0+\.00$/.test(amount) ? { color: "text.muted" } : undefined} />;
}

function Totals({ report }: { report: DuesReport }) {
  const t = report.totals;
  const c = report.currency;
  return (
    <KeyValues
      columns={3}
      sx={{ mb: 2.5, p: 2, border: 1, borderColor: "divider", borderRadius: "8px", bgcolor: "background.paper" }}
      items={[
        { label: "Owed in all", value: <MoneyText amount={t.outstanding} currency={c} strong sx={{ typography: "h2" }} /> },
        { label: "Patients", value: t.patients },
        { label: "Open invoices", value: t.open_invoices },
        { label: "0–30 days", value: <MoneyText amount={t.current} currency={c} /> },
        { label: "31–60 days", value: <MoneyText amount={t.days_31_60} currency={c} /> },
        { label: "61–90 days", value: <MoneyText amount={t.days_61_90} currency={c} /> },
        { label: "Over 90 days", value: <MoneyText amount={t.over_90} currency={c} /> },
      ]}
    />
  );
}
