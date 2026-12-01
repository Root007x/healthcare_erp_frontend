"use client";

import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import type { Dashboard } from "@/api/types";
import { MoneyText } from "@/components/ui";
import { config } from "@/config";
import { ChartCard } from "./ChartCard";

/** Today's money as a ruled ledger. The dashboard's figures carry no currency: the hospital's one. */
export function MoneyToday({ money }: { money: NonNullable<Dashboard["money"]> }) {
  const c = config.currency;
  return (
    <ChartCard title="Money today" subtitle={`In ${c}`}>
      <Box component="dl" sx={{ m: 0, "& > div + div": { borderTop: 1, borderColor: "divider" } }}>
        <LedgerRow label="Invoiced" value={<MoneyText amount={money.invoiced} currency={c} />} />
        <LedgerRow label="Collected" value={<MoneyText amount={money.collected} currency={c} />} />
        <LedgerRow label="Refunded" value={<MoneyText amount={money.refunded} currency={c} />} />
        <LedgerRow label="Net collected" value={<MoneyText amount={money.net_collected} currency={c} strong />} />
      </Box>
      <Box component="p" sx={{ m: 0, mt: "auto", typography: "caption", color: "text.muted" }}>
        Net collected is what was collected minus what was refunded.
      </Box>
    </ChartCard>
  );
}

function LedgerRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <Box sx={{ display: "flex", alignItems: "baseline", gap: 1.5, py: 1.5, "&:first-of-type": { pt: 0.5 } }}>
      <Box component="dt" sx={{ flexShrink: 0, color: "text.secondary" }}>
        {label}
      </Box>
      <Box component="span" aria-hidden sx={{ minWidth: 24, flex: 1, transform: "translateY(-4px)", borderBottom: "1px dotted", borderColor: "outline.strong" }} />
      <Box component="dd" sx={{ m: 0, fontVariantNumeric: "tabular-nums", fontSize: "1.075rem", fontWeight: 500, color: "text.primary" }}>
        {value}
      </Box>
    </Box>
  );
}
