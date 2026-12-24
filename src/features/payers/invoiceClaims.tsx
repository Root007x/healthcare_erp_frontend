"use client";

import { useState } from "react";
import { api } from "@/api/client";
import { coversDay } from "@/api/payers";
import type { Claim, Invoice, Policy } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  DateTimeText,
  Dialog,
  Field,
  FormError,
  Ident,
  Input,
  KeyValues,
  MoneyText,
  Person,
  Select,
  Table,
  TBody,
  TD,
  TextLink,
  TH,
  THead,
  TR,
  fieldAria,
} from "@/components/ui";
import { formatMoney, fromCents, toCents } from "@/lib/money";
import { positiveAmount } from "@/lib/moneyFields";
import { hospitalDayOf } from "@/lib/time";
import { CheckFirst, ClaimStatusMark, useRefreshMoney, wasLost } from "./claimBits";
import { percentText } from "./PoliciesSection";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";

/** The patient's policies this invoice can be claimed on: active, valid the day it was issued, payer not claimed yet. */
export function claimablePolicies(inv: Invoice, policies: Policy[]): Policy[] {
  const day = hospitalDayOf(inv.issued_at);
  const claimed = new Set(inv.claims.filter((c) => c.status !== "handed_back").map((c) => c.payer.id));
  return policies.filter((p) => p.is_active && coversDay(p, day) && !claimed.has(p.payer.id));
}

/** What the policy covers of the bill, half a paisa rounded up, and never more than is owed. */
function mostCents(inv: Invoice, p: Policy): bigint {
  const bill = toCents(inv.total) - toCents(inv.returned) - toCents(inv.credited);
  const share = (bill * toCents(p.cover_percent) + 5000n) / 10000n;
  const owed = toCents(inv.balance);
  return share < owed ? share : owed;
}

/**
 * Bill part of an invoice to the patient's insurer or company (guide 3.9, `claims:manage`).
 * Done before taking the patient's part. The amount is left out unless typed, so the server
 * claims as much as the policy and the balance allow.
 */
export function BillInsurerDialog({ invoice: inv, policies, onClose }: { invoice: Invoice; policies: Policy[]; onClose: () => void }) {
  const refresh = useRefreshMoney();
  const [policyId, setPolicyId] = useState(policies[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [approval, setApproval] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [top, setTop] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState(false);
  const [made, setMade] = useState<Claim | null>(null);
  const policy = policies.find((p) => p.id === policyId);
  const most = policy ? mostCents(inv, policy) : 0n;

  const save = async () => {
    setTop(null);
    const typed = amount.trim() ? positiveAmount(amount) : null;
    const wrong =
      amount.trim() && !typed
        ? "Enter an amount above zero, or leave it empty."
        : typed && toCents(typed) > most
          ? `At most ${formatMoney(fromCents(most), inv.currency)}.`
          : null;
    setProblem(wrong);
    if (wrong || !policy) return;
    setBusy(true);
    try {
      setMade(
        await api.post<Claim>(`/invoices/${inv.id}/claims`, {
          policy_id: policy.id,
          amount: typed ?? undefined,
          approval_reference: approval.trim() || undefined,
        }),
      );
    } catch (err) {
      if (wasLost(err)) setGone(true);
      else setTop(err);
    } finally {
      refresh(inv.id);
      setBusy(false);
    }
  };

  if (gone) return <CheckFirst what="the claim" where="the invoice's claims" onClose={onClose} />;
  if (made)
    return (
      <Dialog
        open
        onOpenChange={onClose}
        title={`Claim ${made.number} made`}
        size="sm"
        footer={
          <Button variant="primary" onClick={onClose} autoFocus>
            Back to the invoice
          </Button>
        }
      >
        <KeyValues
          items={[
            { label: `Billed to ${made.payer.name}`, value: <MoneyText amount={made.amount} currency={inv.currency} strong /> },
            { label: "Left for the patient to pay", value: <MoneyText amount={made.invoice.balance} currency={inv.currency} strong /> },
          ]}
        />
      </Dialog>
    );

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Bill ${inv.number} to an insurer or company`}
      description="Do this before taking the patient's part: a claim never exceeds what they still owe."
      size="md"
      dismissable={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} loading={busy}>
            Make the claim
          </Button>
        </>
      }
    >
      <Stack spacing={2}>
        <FormError error={top} />
        <Field label="Policy" htmlFor="claim-policy" required>
          <Select
            {...fieldAria("claim-policy")}
            value={policyId}
            onChange={(e) => {
              setPolicyId(e.target.value);
              setProblem(null);
            }}
          >
            {policies.map((p) => (
              <option key={p.id} value={p.id}>
                {p.payer.name}, {p.member_number}, covers {percentText(p.cover_percent)}
              </option>
            ))}
          </Select>
        </Field>
        <Box component="p" role="status" sx={{ m: 0, typography: "body2" }}>
          The patient owes <MoneyText amount={inv.balance} currency={inv.currency} strong />. This policy can take up to{" "}
          <MoneyText amount={fromCents(most)} currency={inv.currency} strong /> of it.
        </Box>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
          <Field label="Amount" htmlFor="claim-amount" error={problem ?? undefined} hint="Leave empty to claim all it covers." optional>
            <Input
              {...fieldAria("claim-amount", problem ?? undefined, true)}
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              sx={{ fontVariantNumeric: "tabular-nums" }}
            />
          </Field>
          <Field label="Approval reference" htmlFor="claim-approval" hint="If the payer approved it beforehand." optional>
            <Input {...fieldAria("claim-approval", undefined, true)} maxLength={100} autoComplete="off" value={approval} onChange={(e) => setApproval(e.target.value)} />
          </Field>
        </Box>
      </Stack>
    </Dialog>
  );
}

/** The claims on an invoice, on the invoice itself. */
export function InvoiceClaims({ inv }: { inv: Invoice }) {
  const { can } = useAuth();
  return (
    <Table label="Claims on this invoice">
      <THead>
        <tr>
          <TH>Claim</TH>
          <TH>Insurer or company</TH>
          <TH>Made</TH>
          <TH align="right">Billed</TH>
          <TH align="right">Received</TH>
          <TH align="right">Outstanding</TH>
          <TH>Status</TH>
        </tr>
      </THead>
      <TBody>
        {inv.claims.map((c) => (
          <TR key={c.id} muted={c.status === "handed_back"}>
            <TD>
              {can("payers:read") ? (
                <TextLink href={`/billing/claims/${c.id}`}>
                  <Ident>{c.number}</Ident>
                </TextLink>
              ) : (
                <Ident>{c.number}</Ident>
              )}
            </TD>
            <TD>
              {c.payer.name}
              <Box sx={{ typography: "caption", color: "text.secondary" }}>
                Member <Ident>{c.member_number}</Ident>
                {c.approval_reference && <>, approval {c.approval_reference}</>}
              </Box>
            </TD>
            <TD>
              <DateTimeText iso={c.claimed_at} />
              <Box sx={{ typography: "caption", color: "text.secondary" }}>
                <Person person={c.claimed_by} />
              </Box>
            </TD>
            <TD align="right">
              <MoneyText amount={c.amount} currency={inv.currency} />
            </TD>
            <TD align="right">
              <MoneyText amount={c.received} currency={inv.currency} />
            </TD>
            <TD align="right">
              <MoneyText amount={c.outstanding} currency={inv.currency} />
            </TD>
            <TD>
              <ClaimStatusMark status={c.status} />
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
