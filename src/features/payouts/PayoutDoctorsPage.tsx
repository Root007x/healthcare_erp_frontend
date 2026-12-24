"use client";

import { useState } from "react";
import { Guard } from "@/components/shell/Guard";
import {
  EmptyState,
  ErrorNotice,
  LoadingBlock,
  Notice,
  PageHeader,
  SearchInput,
  Table,
  TBody,
  TD,
  TextLink,
  TH,
  THead,
  Toolbar,
  TR,
} from "@/components/ui";
import type { Service } from "@/api/types";
import { useSearchParamState } from "@/lib/hooks";
import { usePayoutDoctors } from "./api";
import Box from "@mui/material/Box";

/** Whose fee shares to look at (guide 3.9, "Doctors' fee shares and payouts"). */
export function PayoutDoctorsPage() {
  return (
    <Guard all={["payouts:read"]}>
      <Doctors />
    </Guard>
  );
}

function Doctors() {
  const { doctors, canList, readsServices, loading, error, refetch } = usePayoutDoctors();
  const [q, setQ] = useSearchParamState("q");
  const [text, setText] = useState(q);
  const wanted = text.trim().toLowerCase();
  const shown = doctors.filter((d) => d.full_name.toLowerCase().includes(wanted));

  return (
    <>
      <PageHeader title="Doctor payouts" description="Each doctor's share of the fees patients have paid, and what was paid out to them." />
      {!canList ? (
        <Notice tone="caution" title="The list of doctors can't be shown">
          Choosing a doctor needs the permission staff:read or services:read. Ask an administrator.
        </Notice>
      ) : error ? (
        <ErrorNotice error={error} onRetry={refetch} />
      ) : loading ? (
        <LoadingBlock label="Loading doctors" />
      ) : (
        <>
          <Toolbar>
            <SearchInput
              label="Search by name"
              value={text}
              onChange={(v) => {
                setText(v);
                setQ(v.trim() || null);
              }}
              sx={{ width: { xs: "100%", sm: "280px" } }}
            />
          </Toolbar>
          {shown.length === 0 ? (
            <EmptyState title={wanted ? "No doctor matches" : "No doctors yet"} />
          ) : (
            <Table label="Doctors">
              <THead>
                <tr>
                  <TH>Doctor</TH>
                  {readsServices && <TH>Share of their own services</TH>}
                </tr>
              </THead>
              <TBody>
                {shown.map((d) => (
                  <TR key={d.id}>
                    <TD>
                      <TextLink href={`/billing/payouts/${d.id}`}>{d.full_name}</TextLink>
                    </TD>
                    {readsServices && (
                      <TD>
                        <Shares services={d.services} />
                      </TD>
                    )}
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </>
      )}
    </>
  );
}

function Shares({ services }: { services: Service[] }) {
  const shared = services.filter((s) => s.doctor_share_percent && Number(s.doctor_share_percent) > 0);
  if (!shared.length)
    return (
      <Box component="span" sx={{ color: "text.muted" }}>
        No share set on the price list
      </Box>
    );
  return (
    <>
      {shared.map((s) => (
        <Box key={s.id} sx={{ color: s.is_active ? undefined : "text.muted" }}>
          {Number(s.doctor_share_percent)}% of {s.name}
          {!s.is_active && " (inactive)"}
        </Box>
      ))}
    </>
  );
}
