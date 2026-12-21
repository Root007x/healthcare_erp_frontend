"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { isApiError } from "@/api/client";
import type { Dispensation, Medicine, SafetyWarning } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  ButtonLink,
  EmptyState,
  ErrorNotice,
  Field,
  FormError,
  Ident,
  Input,
  LoadingBlock,
  MoneyText,
  Notice,
  OverriddenWarnings,
  PageHeader,
  SafetyOverride,
  Section,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  fieldAria,
  overrideReasonProblem,
  safetyWarningsOf,
} from "@/components/ui";
import { config } from "@/config";
import { TakePaymentDialog } from "@/features/billing/TakePaymentDialog";
import { AllergyBanner } from "@/features/clinical/AllergyBanner";
import { PatientPicker } from "@/features/patients/PatientPicker";
import { useSearchParamState } from "@/lib/hooks";
import { fromCents, toCents } from "@/lib/money";
import { invalidateAfterHandover, sell, useOtcMedicines, useStock } from "./api";
import { MedicineName, qty } from "./shared";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import AddRounded from "@mui/icons-material/AddRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";

/**
 * Selling medicines without a prescription (guide 3.10, `pharmacy:dispense`): a registered
 * buyer, medicines marked over the counter, one invoice for exactly what was sold. A sale
 * that matches an allergy or repeats a drug comes back as warnings; going ahead needs a
 * reason, kept with the sale.
 */
export function CounterSalePage() {
  return (
    <Guard all={["pharmacy:dispense"]}>
      <CounterSale />
    </Guard>
  );
}

interface Line {
  key: number;
  medicine_id: string;
  quantity: string;
}

let nextKey = 1;
const emptyLine = (): Line => ({ key: nextKey++, medicine_id: "", quantity: "" });

function CounterSale() {
  const [patientId, setPatientId] = useSearchParamState("patient");
  const [sold, setSold] = useState<Dispensation | null>(null);
  const [round, setRound] = useState(0);

  if (sold) {
    return (
      <>
        <PageHeader title="Counter sale" />
        <SaleResult
          sale={sold}
          onNew={() => {
            setSold(null);
            setPatientId(null);
            setRound((r) => r + 1);
          }}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Counter sale"
        description="Medicines that may be sold without a prescription, to a registered patient. Walk-in buyers are registered first: name and sex are enough."
      />
      <Stack spacing={2.5}>
        <Section title="Buyer">
          <PatientPicker
            value={patientId || null}
            onChange={(p) => setPatientId(p?.id ?? null)}
            label="Find the buyer"
            autoFocus={!patientId}
            registerReturnTo="/pharmacy/sale"
          />
          {patientId && <AllergyBanner patientId={patientId} />}
        </Section>
        {patientId && <SaleForm key={`${patientId}-${round}`} patientId={patientId} onSold={setSold} />}
      </Stack>
    </>
  );
}

function SaleForm({ patientId, onSold }: { patientId: string; onSold: (d: Dispensation) => void }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const otc = useOtcMedicines();
  const stock = useStock();
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [top, setTop] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState(false);
  const [warned, setWarned] = useState<{ warnings: SafetyWarning[]; medicines: string } | null>(null);
  const [override, setOverride] = useState("");
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const overrideRef = useRef<HTMLTextAreaElement>(null);

  if (otc.error) return <ErrorNotice error={otc.error} onRetry={() => otc.refetch()} />;
  if (!otc.data) return <LoadingBlock label="Loading the medicines on sale" />;

  const sellable = otc.data.filter((m) => m.is_active);
  if (sellable.length === 0) {
    return (
      <EmptyState title="Nothing is marked for sale over the counter">
        A pharmacy manager marks medicines as over the counter in the medicine catalogue.
      </EmptyState>
    );
  }
  const byId = new Map(sellable.map((m) => [m.id, m]));
  const usable = new Map((stock.data ?? []).map((s) => [s.medicine.id, s.usable]));
  // Warnings are about the medicines they were found for: change those and they go.
  const medicines = lines.map((l) => l.medicine_id).join(",");
  const warnings = warned && warned.medicines === medicines ? warned.warnings : null;

  const total = lines.reduce((s, l) => {
    const m = byId.get(l.medicine_id);
    const n = Number(l.quantity);
    return m?.unit_price && Number.isInteger(n) && n > 0 ? s + toCents(m.unit_price) * BigInt(n) : s;
  }, 0n);

  const change = (key: number, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const submit = async () => {
    setTop(null);
    const p: Record<string, string> = {};
    const seen = new Set<string>();
    for (const l of lines) {
      const m = byId.get(l.medicine_id);
      if (!m) p[`m${l.key}`] = "Choose a medicine.";
      else if (seen.has(m.id)) p[`m${l.key}`] = "Already on this sale: put the whole quantity on one line.";
      else if (!m.unit_price) p[`m${l.key}`] = "It has no selling price yet.";
      if (m) seen.add(m.id);
      const n = Number(l.quantity);
      if (!Number.isInteger(n) || n < 1 || n > 100_000) p[`q${l.key}`] = "Whole units, 1 or more.";
      else if (m && usable.has(m.id) && n > usable.get(m.id)!) p[`q${l.key}`] = `Only ${qty(usable.get(m.id)!)} in stock.`;
    }
    setProblems(p);
    if (Object.keys(p).length) return;
    if (warnings) {
      const problem = overrideReasonProblem(override);
      setOverrideError(problem);
      if (problem) {
        overrideRef.current?.focus();
        return;
      }
    }
    setBusy(true);
    try {
      const sale = await sell({
        patient_id: patientId,
        items: lines.map((l) => ({ medicine_id: l.medicine_id, quantity: Number(l.quantity) })),
        // Only counts if the server still finds warnings.
        ...(warnings ? { override_reason: override.trim() } : {}),
      });
      invalidateAfterHandover(qc);
      toast.success(`Sold: invoice ${sale.invoice.number}`);
      onSold(sale);
    } catch (err) {
      const found = safetyWarningsOf(err);
      if (found) {
        setWarned({ warnings: found, medicines });
        setTimeout(() => overrideRef.current?.focus(), 0);
      } else if (isApiError(err) && err.networkError) {
        // A sale moves stock and issues an invoice: never resent blindly (guide 9.3).
        invalidateAfterHandover(qc);
        setLost(true);
      } else {
        invalidateAfterHandover(qc);
        setTop(err);
      }
    } finally {
      setBusy(false);
    }
  };

  if (lost) {
    return (
      <Notice tone="caution" live="assertive" title="We couldn't confirm the sale">
        The connection dropped before the server answered, so the sale may or may not have gone through.{" "}
        {can("billing:read")
          ? "Look for a new pharmacy invoice on the buyer's account in billing before selling again."
          : "Ask the billing desk whether a new pharmacy invoice was issued for this buyer before selling again."}
        <Box sx={{ mt: 1.5 }}>
          <Button size="sm" onClick={() => location.reload()}>
            Start again
          </Button>
        </Box>
      </Notice>
    );
  }

  return (
    <Section title="Medicines" description="Taken from unexpired stock, earliest expiry first.">
      <Stack spacing={2}>
        <FormError error={top} />
        {warnings && (
          <SafetyOverride
            ref={overrideRef}
            warnings={warnings}
            reason={override}
            onReasonChange={(r) => {
              setOverride(r);
              if (overrideError) setOverrideError(overrideReasonProblem(r));
            }}
            error={overrideError}
            verb="sell"
            id="sale-override"
          />
        )}
        <Box component="ol" sx={{ m: 0, p: 0, listStyle: "none", "& > :not(:last-child)": { mb: 1.5 } }}>
          {lines.map((l, i) => {
            const m = byId.get(l.medicine_id) ?? null;
            const n = Number(l.quantity);
            const amount = m?.unit_price && Number.isInteger(n) && n > 0 ? toCents(m.unit_price) * BigInt(n) : null;
            return (
              <Box
                component="li"
                key={l.key}
                sx={{
                  display: "grid",
                  gap: 1.5,
                  alignItems: "start",
                  gridTemplateColumns: { xs: "1fr", sm: "minmax(0, 1fr) 128px 140px auto" },
                }}
              >
                <Field
                  label={`Medicine ${i + 1}`}
                  htmlFor={`sale-m-${l.key}`}
                  error={problems[`m${l.key}`]}
                  hint={m ? <StockHint m={m} usable={usable.get(m.id)} /> : undefined}
                >
                  <Select
                    {...fieldAria(`sale-m-${l.key}`, problems[`m${l.key}`], true)}
                    value={l.medicine_id}
                    onChange={(e) => change(l.key, { medicine_id: e.target.value })}
                  >
                    <option value="">Choose…</option>
                    {sellable.map((med) => (
                      <option key={med.id} value={med.id} disabled={!med.unit_price}>
                        {[med.name, med.strength].filter(Boolean).join(" ")}
                        {med.unit_price ? "" : " (no price yet)"}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Units" htmlFor={`sale-q-${l.key}`} error={problems[`q${l.key}`]}>
                  <Input
                    {...fieldAria(`sale-q-${l.key}`, problems[`q${l.key}`], true)}
                    inputMode="numeric"
                    autoComplete="off"
                    value={l.quantity}
                    onChange={(e) => change(l.key, { quantity: e.target.value })}
                    sx={{ fontVariantNumeric: "tabular-nums" }}
                  />
                </Field>
                <Box sx={{ pt: { sm: 3.5 }, textAlign: { sm: "right" }, typography: "body2" }}>
                  {amount !== null && <MoneyText amount={fromCents(amount)} currency={config.currency} />}
                </Box>
                <Box sx={{ pt: { sm: 3 } }}>
                  {lines.length > 1 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Remove medicine ${i + 1}`}
                      icon={<CloseRounded sx={{ fontSize: 16 }} />}
                      onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                    />
                  )}
                </Box>
              </Box>
            );
          })}
        </Box>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 2 }}>
          <Button
            size="sm"
            variant="ghost"
            icon={<AddRounded sx={{ fontSize: 16 }} />}
            disabledReason={lines.length >= 30 ? "A sale holds at most 30 medicines." : null}
            onClick={() => setLines((ls) => [...ls, emptyLine()])}
          >
            Add a medicine
          </Button>
          <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
            <Box component="p" role="status" sx={{ m: 0, typography: "body2" }}>
              Total <MoneyText amount={fromCents(total)} currency={config.currency} strong />
            </Box>
            <Button variant="primary" loading={busy} onClick={submit}>
              {warnings ? "Sell anyway" : "Sell"}
            </Button>
          </Box>
        </Box>
      </Stack>
    </Section>
  );
}

function StockHint({ m, usable }: { m: Medicine; usable: number | undefined }) {
  return (
    <>
      {m.unit_price ? <MoneyText amount={m.unit_price} currency={config.currency} /> : "No price yet"} each
      {usable !== undefined && ` · ${qty(usable)} in stock`}
    </>
  );
}

function SaleResult({ sale, onNew }: { sale: Dispensation; onNew: () => void }) {
  const { can } = useAuth();
  const [paying, setPaying] = useState(false);
  return (
    <Stack spacing={2.5}>
      <Notice
        tone="calm"
        title={can("billing:collect") ? "Sold. Take payment now" : "Sold. Send the buyer to the cashier"}
        action={
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
            {can("billing:collect") && (
              <Button size="sm" variant="primary" onClick={() => setPaying(true)}>
                Take payment
              </Button>
            )}
            <ButtonLink size="sm" href={`/pharmacy/handovers/${sale.id}`}>
              Open the sale
            </ButtonLink>
            <Button size="sm" variant="ghost" onClick={onNew}>
              New sale
            </Button>
          </Box>
        }
      >
        Invoice <Ident copy>{sale.invoice.number}</Ident> for{" "}
        <MoneyText amount={sale.invoice.total} currency={config.currency} strong /> was issued for exactly what was sold.
      </Notice>
      <OverriddenWarnings reason={sale.override_reason} warnings={sale.overridden_warnings} who="Sold" />
      <Table label="What was handed over">
        <THead>
          <tr>
            <TH>Medicine</TH>
            <TH>Batch</TH>
            <TH align="right">Units</TH>
          </tr>
        </THead>
        <TBody>
          {sale.items.map((l) => (
            <TR key={l.id}>
              <TD>
                <MedicineName medicine={l.medicine} generic={false} />
              </TD>
              <TD>
                <Ident>{l.batch_number}</Ident>
              </TD>
              <TD align="right">{qty(l.quantity)}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
      <TakePaymentDialog invoiceId={paying ? sale.invoice.id : null} onClose={() => setPaying(false)} />
    </Stack>
  );
}
