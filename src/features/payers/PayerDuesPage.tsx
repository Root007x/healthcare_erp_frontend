"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { downloadFile } from "@/api/client";
import { usePayerDues } from "@/api/payers";
import type { PayerDuesReport } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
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
import { payerKindLabel } from "@/lib/labels";
import Box from "@mui/material/Box";
import DownloadRounded from "@mui/icons-material/DownloadRounded";

/**
 * What insurers and companies owe the hospital (guide 3.11, `GET /reports/payer-dues`), by
 * how long ago the claims were made. The patients' own dues are on the Dues page.
 */
export function PayerDuesPage() {
  return (
    <Guard any={["claims:settle", "reports:financial"]}>
      <PayerDues />
    </Guard>
  );
}

function PayerDues() {
  const router = useRouter();
  const { can } = useAuth();
  const canOpen = can("payers:read");
  const { data, error, isPending, isFetching, refetch } = usePayerDues();
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<unknown>(null);

  const download = async () => {
    setDownloading(true);
    setDownloadError(null);
    try {
      await downloadFile("/reports/payer-dues", { format: "csv" }, "payer-dues.csv");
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
        title="Dues from insurers"
        description={
          <>
            What insurers and companies owe as of {data ? <DayText day={data.as_of} long /> : "today"}, by how long ago it was
            claimed.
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
        <LoadingBlock label="Adding up what they owe" />
      ) : data.rows.length === 0 ? (
        <EmptyState title="No insurer or company owes anything">Every claim is settled or handed back.</EmptyState>
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          <Totals report={data} />
          <Table label="Dues by insurer or company">
            <THead>
              <tr>
                <TH>Insurer or company</TH>
                <TH>Oldest claim</TH>
                <TH align="right">Claims</TH>
                <TH align="right">0–30 days</TH>
                <TH align="right">31–60</TH>
                <TH align="right">61–90</TH>
                <TH align="right">Over 90</TH>
                <TH align="right">Owed</TH>
              </tr>
            </THead>
            <TBody>
              {data.rows.map((r) => (
                <TR key={r.payer_id} onClick={canOpen ? () => router.push(`/billing/payers/${r.payer_id}`) : undefined}>
                  <TD>
                    <Box component="span" sx={{ fontWeight: 500 }}>
                      {r.name}
                    </Box>
                    <Box sx={{ typography: "caption", color: "text.secondary" }}>{payerKindLabel[r.kind]}</Box>
                  </TD>
                  <TD>
                    <DayText day={r.oldest_claim_date} />
                  </TD>
                  <TD align="right">{r.open_claims}</TD>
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
                    <Aged amount={r.over_90} currency={data.currency} late />
                  </TD>
                  <TD align="right">
                    <MoneyText amount={r.outstanding} currency={data.currency} strong />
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

/** Zero buckets fade; money claimed over 90 days ago is in the alert colour. */
function Aged({ amount, currency, late }: { amount: string; currency: string; late?: boolean }) {
  const zero = /^0+\.00$/.test(amount);
  return <MoneyText amount={amount} currency={currency} sx={zero ? { color: "text.muted" } : late ? { color: "error.main" } : undefined} />;
}

function Totals({ report }: { report: PayerDuesReport }) {
  const t = report.totals;
  const c = report.currency;
  return (
    <KeyValues
      columns={3}
      sx={{ mb: 2.5, p: 2, border: 1, borderColor: "divider", borderRadius: "8px", bgcolor: "background.paper" }}
      items={[
        { label: "Owed in all", value: <MoneyText amount={t.outstanding} currency={c} strong sx={{ typography: "h2" }} /> },
        { label: "Insurers and companies", value: t.payers },
        { label: "Open claims", value: t.open_claims },
        { label: "Claimed in the last 30 days", value: <MoneyText amount={t.current} currency={c} /> },
        { label: "31–60 days ago", value: <MoneyText amount={t.days_31_60} currency={c} /> },
        { label: "61–90 days ago", value: <MoneyText amount={t.days_61_90} currency={c} /> },
        { label: "Over 90 days ago", value: <MoneyText amount={t.over_90} currency={c} /> },
      ]}
    />
  );
}
