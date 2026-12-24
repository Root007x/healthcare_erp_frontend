"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { isApiError } from "@/api/client";
import type { Dispensation, WardOrder } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  ConfirmDialog,
  DateTimeText,
  EmptyState,
  ErrorNotice,
  Ident,
  Input,
  LoadingBlock,
  MoneyText,
  Notice,
  PageHeader,
  PatientIdentity,
  Section,
  StatusMark,
  Table,
  TBody,
  TD,
  TextLink,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { config } from "@/config";
import { routeLabel } from "@/lib/labels";
import { medicineLabel } from "@/lib/medicine";
import { invalidateAfterHandover, supplyWard, useStock, useWardOrders } from "./api";
import { MedicineName, qty } from "./shared";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";

/** The most one supply may hold. */
const MAX_LINES = 30;

/**
 * What the ward may need (guide 3.15, `pharmacy:dispense` + `prescriptions:read`): the
 * running medicine orders of patients in hospital, by stay. Sending units takes the stock
 * and bills the stay in one step; unused ones come back through the handover's returns.
 */
export function WardSupplyPage() {
  return (
    <Guard all={["pharmacy:dispense", "prescriptions:read"]}>
      <WardSupply />
    </Guard>
  );
}

function WardSupply() {
  const { can } = useAuth();
  const orders = useWardOrders();
  const stock = useStock(can("pharmacy:read"));
  const usable = stock.data ? new Map(stock.data.map((s) => [s.medicine.id, s.usable])) : null;

  const stays = new Map<string, WardOrder[]>();
  for (const o of orders.data ?? []) stays.set(o.admission_id, [...(stays.get(o.admission_id) ?? []), o]);
  const byNumber = [...stays.values()].sort((a, b) => a[0].admission_number.localeCompare(b[0].admission_number));

  return (
    <>
      <PageHeader
        title="Ward supply"
        description="Medicines running for patients in hospital. What you send leaves the stock and is billed on the stay at once."
        actions={
          <Button onClick={() => void orders.refetch()} loading={orders.isFetching && !!orders.data}>
            Refresh
          </Button>
        }
      />
      {orders.error && !orders.data ? (
        <ErrorNotice error={orders.error} onRetry={() => orders.refetch()} />
      ) : !orders.data ? (
        <LoadingBlock label="Loading the ward's medicines" />
      ) : byNumber.length === 0 ? (
        <EmptyState title="Nothing to supply">No patient in hospital has a medicine running.</EmptyState>
      ) : (
        <Stack spacing={2.5}>
          {byNumber.map((list) => (
            <StaySupply key={list[0].admission_id} orders={list} usable={usable} reload={orders.refetch} />
          ))}
        </Stack>
      )}
    </>
  );
}

function StaySupply({
  orders,
  usable,
  reload,
}: {
  orders: WardOrder[];
  usable: Map<string, number> | null;
  reload: () => Promise<{ isSuccess: boolean; error: unknown }>;
}) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [units, setUnits] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);
  const [sent, setSent] = useState<Dispensation | null>(null);
  /** What was asked for when no answer came, with the units on record before it. */
  const [lost, setLost] = useState<{ order: WardOrder; asked: number }[] | null>(null);
  const [checked, setChecked] = useState(false);
  const [checkError, setCheckError] = useState<unknown>(null);
  const { patient, admission_id, admission_number } = orders[0];
  const lines = orders.flatMap((o) => (units[o.id]?.trim() ? [{ order: o, asked: Number(units[o.id]) }] : []));

  const review = () => {
    const p: Record<string, string> = {};
    for (const { order: o, asked } of lines) {
      const left = usable?.get(o.medicine.id);
      if (!Number.isInteger(asked) || asked < 1) p[o.id] = "Whole units, 1 or more.";
      else if (asked > 100_000) p[o.id] = "At most 100,000 units at a time.";
      else if (left !== undefined && asked > left) p[o.id] = `Only ${qty(left)} in stock.`;
    }
    setProblems(p);
    if (Object.keys(p).length === 0) {
      setSent(null);
      setConfirming(true);
    }
  };

  const check = async () => {
    setChecked(false);
    setCheckError(null);
    const r = await reload();
    // A failed reload leaves the old figures up, which would wrongly say "it wasn't sent".
    if (r.isSuccess) setChecked(true);
    else setCheckError(r.error);
  };

  return (
    <Section
      title={<Ident>{admission_number}</Ident>}
      description={<PatientIdentity patient={patient} size="sm" />}
      actions={can("admissions:read") ? <TextLink href={`/admissions/${admission_id}`}>Open the stay</TextLink> : undefined}
    >
      {sent && (
        <Notice tone="calm" title="Sent to the ward" sx={{ mb: 2 }}>
          Billed on invoice <Ident>{sent.invoice.number}</Ident>, <MoneyText amount={sent.invoice.total} currency={config.currency} strong />.{" "}
          {can("pharmacy:read") && <TextLink href={`/pharmacy/handovers/${sent.id}`}>Open the handover</TextLink>}
        </Notice>
      )}
      {lost && (
        <Notice
          tone="caution"
          live="assertive"
          title="We couldn't confirm the supply"
          sx={{ mb: 2 }}
          action={
            <Button size="sm" onClick={() => (checked ? setLost(null) : void check())}>
              {checked ? "I've checked" : "Check again"}
            </Button>
          }
        >
          The connection dropped before the hospital&apos;s system answered. Don&apos;t send it again before checking: it would be
          taken from stock and billed twice.
          {checkError ? <ErrorNotice error={checkError} compact sx={{ mt: 1 }} /> : null}
          {checked && (
            <Box component="ul" sx={{ mt: 1, mb: 0, pl: 2.5 }}>
              {lost.map(({ order, asked }) => {
                const now = orders.find((o) => o.id === order.id)?.supplied;
                return (
                  <li key={order.id}>
                    {medicineLabel(order.medicine)}: you asked for {qty(asked)};{" "}
                    {now === undefined
                      ? "the order is no longer running"
                      : now === order.supplied
                        ? `still ${qty(now)} supplied, so it wasn't sent`
                        : `supplied went from ${qty(order.supplied)} to ${qty(now)}`}
                    .
                  </li>
                );
              })}
            </Box>
          )}
        </Notice>
      )}
      <Table label={`Medicines running for ${patient.full_name}`}>
        <THead>
          <tr>
            <TH>Medicine</TH>
            <TH>Order</TH>
            <TH align="right">Supplied so far</TH>
            {usable && <TH align="right">In stock</TH>}
            <TH>Send now</TH>
          </tr>
        </THead>
        <TBody>
          {orders.map((o) => (
            <TR key={o.id}>
              <TD>
                <MedicineName medicine={o.medicine} />
              </TD>
              <TD>
                {o.dose}, {routeLabel[o.route].toLowerCase()}, {o.frequency}{" "}
                {o.as_needed && <StatusMark tone="calm">As needed</StatusMark>}
                <Box sx={{ typography: "caption", color: "text.secondary" }}>
                  Ordered <DateTimeText iso={o.ordered_at} />
                </Box>
              </TD>
              <TD align="right" sx={{ fontVariantNumeric: "tabular-nums" }}>
                {qty(o.supplied)}
              </TD>
              {usable && (
                <TD align="right" sx={{ fontVariantNumeric: "tabular-nums" }}>
                  {qty(usable.get(o.medicine.id) ?? 0)}
                </TD>
              )}
              <TD sx={{ width: 150 }}>
                <Input
                  aria-label={`Units of ${medicineLabel(o.medicine)} to send`}
                  aria-invalid={!!problems[o.id]}
                  aria-describedby={problems[o.id] ? `ward-${o.id}-error` : undefined}
                  inputMode="numeric"
                  autoComplete="off"
                  value={units[o.id] ?? ""}
                  onChange={(e) => setUnits((u) => ({ ...u, [o.id]: e.target.value }))}
                  sx={{ fontVariantNumeric: "tabular-nums" }}
                />
                {problems[o.id] && (
                  <Box id={`ward-${o.id}-error`} role="alert" sx={{ mt: 0.5, typography: "caption", color: "error.main" }}>
                    {problems[o.id]}
                  </Box>
                )}
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
      <Box sx={{ mt: 2, display: "flex", justifyContent: "flex-end" }}>
        <Button
          variant="primary"
          onClick={review}
          disabledReason={lost ? "Check the last supply first." : lines.length === 0 ? "Enter the units to send." : lines.length > MAX_LINES ? `At most ${MAX_LINES} medicines at a time: send the rest after.` : null}
        >
          Send to the ward
        </Button>
      </Box>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Send to the ward for ${patient.full_name}?`}
        consequence={
          <>
            <Box component="ul" sx={{ mt: 0, pl: 2.5 }}>
              {lines.map(({ order, asked }) => (
                <li key={order.id}>
                  {qty(asked)} × {medicineLabel(order.medicine)}
                </li>
              ))}
            </Box>
            Taken from stock now and billed on <Ident>{admission_number}</Ident>.
          </>
        }
        confirmLabel="Send and bill"
        onConfirm={async () => {
          try {
            const d = await supplyWard(
              admission_id,
              lines.map((l) => ({ medication_order_id: l.order.id, quantity: l.asked })),
            );
            setSent(d);
            setUnits({});
            toast.success(`Sent: invoice ${d.invoice.number}`);
          } catch (err) {
            if (!isApiError(err) || !err.networkError) {
              invalidateAfterHandover(qc);
              throw err;
            }
            // It moves stock and issues an invoice: never resent blindly (guide 9.3).
            setLost(lines);
            setUnits({});
            void check();
          }
          invalidateAfterHandover(qc);
        }}
      />
    </Section>
  );
}
