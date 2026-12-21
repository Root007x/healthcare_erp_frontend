"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { downloadFile } from "@/api/client";
import type { PayablesReport } from "@/api/types";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  DayText,
  EmptyState,
  ErrorNotice,
  FormError,
  KeyValues,
  LoadingBlock,
  MoneyText,
  PageHeader,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { PAYABLES_READERS, usePayables } from "./api";
import Box from "@mui/material/Box";
import DownloadRounded from "@mui/icons-material/DownloadRounded";

/**
 * What the hospital owes its suppliers (guide 3.10, `GET /reports/payables`), by how far
 * past the due dates it is. Only suppliers with a balance appear; a negative one means the
 * supplier owes the hospital.
 */
export function PayablesPage() {
  return (
    <Guard any={PAYABLES_READERS}>
      <Payables />
    </Guard>
  );
}

function Payables() {
  const router = useRouter();
  const { data, error, isPending, isFetching, refetch } = usePayables();
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<unknown>(null);

  const download = async () => {
    setDownloading(true);
    setDownloadError(null);
    try {
      await downloadFile("/reports/payables", { format: "csv" }, "payables.csv");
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
        title="Payables"
        description={
          <>
            What suppliers are owed as of {data ? <DayText day={data.as_of} long /> : "today"}, by how far past the due dates
            it is. Payments and returns count against the oldest bills first.
          </>
        }
        actions={
          <Button icon={<DownloadRounded sx={{ fontSize: 16 }} />} onClick={download} loading={downloading}>
            Download CSV
          </Button>
        }
      />
      <FormError error={downloadError} sx={{ mb: 2 }} />

      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Adding up what suppliers are owed" />
      ) : data.rows.length === 0 ? (
        <EmptyState title="No supplier is owed anything">Every recorded supplier invoice is paid or credited.</EmptyState>
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          <Totals report={data} />
          <Table label="Payables by supplier">
            <THead>
              <tr>
                <TH>Supplier</TH>
                <TH>Oldest due</TH>
                <TH align="right">Bills</TH>
                <TH align="right">Not due</TH>
                <TH align="right">1–30 days late</TH>
                <TH align="right">31–60</TH>
                <TH align="right">61–90</TH>
                <TH align="right">Over 90</TH>
                <TH align="right">Owed</TH>
              </tr>
            </THead>
            <TBody>
              {data.rows.map((r) => (
                <TR key={r.supplier_id} onClick={() => router.push(`/pharmacy/suppliers/${r.supplier_id}`)}>
                  <TD>
                    <Box component="span" sx={{ fontWeight: 500 }}>
                      {r.name}
                    </Box>
                    {r.phone && <Box sx={{ typography: "caption", color: "text.secondary" }}>{r.phone}</Box>}
                  </TD>
                  <TD>{r.oldest_due_date ? <DayText day={r.oldest_due_date} /> : <Box component="span" sx={{ color: "text.muted" }}>None open</Box>}</TD>
                  <TD align="right">{r.open_invoices}</TD>
                  <TD align="right">
                    <Aged amount={r.not_due} currency={data.currency} />
                  </TD>
                  <TD align="right">
                    <Aged amount={r.overdue_1_30} currency={data.currency} late />
                  </TD>
                  <TD align="right">
                    <Aged amount={r.overdue_31_60} currency={data.currency} late />
                  </TD>
                  <TD align="right">
                    <Aged amount={r.overdue_61_90} currency={data.currency} late />
                  </TD>
                  <TD align="right">
                    <Aged amount={r.overdue_over_90} currency={data.currency} late />
                  </TD>
                  <TD align="right">
                    <MoneyText amount={r.balance} currency={data.currency} strong />
                    {r.balance.startsWith("-") && <Box sx={{ typography: "caption", color: "text.secondary" }}>they owe us</Box>}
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

/** Zero buckets fade; money already late is in the alert colour. */
function Aged({ amount, currency, late }: { amount: string; currency: string; late?: boolean }) {
  const zero = /^0+\.00$/.test(amount);
  return <MoneyText amount={amount} currency={currency} sx={zero ? { color: "text.muted" } : late ? { color: "error.main" } : undefined} />;
}

function Totals({ report }: { report: PayablesReport }) {
  const t = report.totals;
  const c = report.currency;
  return (
    <KeyValues
      columns={3}
      sx={{ mb: 2.5, p: 2, border: 1, borderColor: "divider", borderRadius: "8px", bgcolor: "background.paper" }}
      items={[
        { label: "Owed in all", value: <MoneyText amount={t.balance} currency={c} strong sx={{ typography: "h2" }} /> },
        { label: "Suppliers", value: t.suppliers },
        { label: "Open bills", value: t.open_invoices },
        { label: "Not yet due", value: <MoneyText amount={t.not_due} currency={c} /> },
        { label: "1–30 days late", value: <MoneyText amount={t.overdue_1_30} currency={c} /> },
        { label: "31–60 days late", value: <MoneyText amount={t.overdue_31_60} currency={c} /> },
        { label: "61–90 days late", value: <MoneyText amount={t.overdue_61_90} currency={c} /> },
        { label: "Over 90 days late", value: <MoneyText amount={t.overdue_over_90} currency={c} /> },
      ]}
    />
  );
}
