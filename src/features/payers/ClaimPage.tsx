"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/api/client";
import { useClaim } from "@/api/payers";
import type { AdjustmentKind, Claim, ClaimAdjustment, PayerRefund } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  ButtonLink,
  DateTimeText,
  Dialog,
  ErrorNotice,
  Field,
  FormError,
  Ident,
  Input,
  KeyValues,
  LoadingBlock,
  MoneyText,
  Notice,
  PageHeader,
  ReasonDialog,
  Section,
  Select,
  Table,
  TBody,
  TD,
  TextLink,
  Textarea,
  TH,
  THead,
  TR,
  fieldAria,
} from "@/components/ui";
import { adjustmentKindLabel, options, paymentMethodLabel } from "@/lib/labels";
import { formatMoney, toCents } from "@/lib/money";
import { positiveAmount, type FormPaymentMethod } from "@/lib/moneyFields";
import { CheckFirst, ClaimStatusMark, isOwnClaim, OWN_CLAIM, PAYER_METHODS, ReversalNote, useRefreshMoney, wasLost } from "./claimBits";
import { percentText } from "./PoliciesSection";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import { visuallyHidden } from "@/theme/visuallyHidden";

/** One claim: what became of the money, and settling what the payer won't pay (guide 3.9). */
export function ClaimPage() {
  return (
    <Guard all={["payers:read"]}>
      <ClaimDetail />
    </Guard>
  );
}

type Open = "adjust" | "refund" | { undo: ClaimAdjustment } | { reverse: PayerRefund } | null;

function ClaimDetail() {
  const { claimId } = useParams<{ claimId: string }>();
  const { can, user } = useAuth();
  const { data: c, error, refetch } = useClaim(claimId);
  const [open, setOpen] = useState<Open>(null);
  const refresh = useRefreshMoney();
  const back = { href: "/billing/claims", label: "Claims" };

  if (error && !c)
    return (
      <>
        <PageHeader title="Claim" back={back} />
        <ErrorNotice error={error} onRetry={() => refetch()} />
      </>
    );
  if (!c) return <LoadingBlock label="Opening the claim" />;

  const own = isOwnClaim(c, user?.id);
  const settles = can("claims:settle");
  const refunds = settles && can("billing:refund");
  const undoes = settles && can("billing:discount");
  const close = () => setOpen(null);

  // Both are refused the second time ("already ..."), so the reason box may simply be sent again.
  const reverse = async (path: string, reason: string, done: string) => {
    try {
      await api.post<Claim>(`/claims/${c.id}/${path}`, { reason });
      toast.success(done);
    } finally {
      refresh(c.invoice.id);
    }
  };

  return (
    <>
      <PageHeader
        back={back}
        title={
          <Box component="span" sx={{ display: "inline-flex", flexWrap: "wrap", alignItems: "baseline", columnGap: 1.5 }}>
            <span>Claim</span>
            <Ident copy>{c.number}</Ident>
          </Box>
        }
        meta={
          <>
            <ClaimStatusMark status={c.status} />
            <TextLink href={`/billing/payers/${c.payer.id}`} sx={{ fontWeight: 500 }}>
              {c.payer.name}
            </TextLink>
            <span>
              Made <DateTimeText iso={c.claimed_at} /> by {c.claimed_by.full_name}
            </span>
          </>
        }
        actions={
          settles && (
            <>
              {toCents(c.outstanding) > 0n && <Button onClick={() => setOpen("adjust")}>The payer won&apos;t pay</Button>}
              {refunds && toCents(c.received) > 0n && (
                <Button onClick={() => setOpen("refund")} disabledReason={own ? OWN_CLAIM : null}>
                  Give money back
                </Button>
              )}
              {toCents(c.outstanding) > 0n && (
                <ButtonLink variant="primary" href={`/billing/payers/${c.payer.id}`}>
                  Record its payment
                </ButtonLink>
              )}
            </>
          )
        }
      />

      <Stack spacing={2.5}>
        {error && <ErrorNotice error={error} onRetry={() => refetch()} compact />}
        {c.policy_set_by_claimer && (
          <Notice tone="caution" title="One person set the policy and made this claim">
            {c.claimed_by.full_name} did both. Check the policy and the approval with {c.payer.name} before settling it.
          </Notice>
        )}
        <Section title="Money">
          <KeyValues
            columns={3}
            items={[
              { label: "Billed to the payer", value: <MoneyText amount={c.amount} strong /> },
              { label: "Received", value: <MoneyText amount={c.received} /> },
              { label: "Outstanding", value: <MoneyText amount={c.outstanding} strong /> },
              { label: "Back to the patient", value: <MoneyText amount={c.handed_back} /> },
              { label: "Written off", value: <MoneyText amount={c.written_off} /> },
              { label: "Given back to the payer", value: <MoneyText amount={c.refunded} /> },
            ]}
          />
        </Section>
        <Section title="The bill">
          <KeyValues
            columns={3}
            items={[
              {
                label: "Patient",
                value: (
                  <>
                    <TextLink href={`/patients/${c.patient.id}`}>{c.patient.full_name}</TextLink> <Ident>{c.patient.patient_number}</Ident>
                  </>
                ),
              },
              {
                label: "Invoice",
                value: can("billing:read") ? (
                  <TextLink href={`/billing/invoices/${c.invoice.id}`}>
                    <Ident>{c.invoice.number}</Ident>
                  </TextLink>
                ) : (
                  <Ident>{c.invoice.number}</Ident>
                ),
              },
              { label: "Issued", value: <DateTimeText iso={c.invoice.issued_at} /> },
              { label: "Invoice total", value: <MoneyText amount={c.invoice.total} /> },
              { label: "The patient still owes", value: <MoneyText amount={c.invoice.balance} /> },
              { label: "Member number", value: <Ident>{c.member_number}</Ident> },
              { label: "The policy covered", value: c.cover_percent && percentText(c.cover_percent) },
              { label: "Approval reference", value: c.approval_reference },
            ]}
          />
        </Section>

        {c.adjustments.length > 0 && (
          <Section title="What the payer didn't pay">
            <Table label="Adjustments">
              <THead>
                <tr>
                  <TH>What happened to it</TH>
                  <TH>Reason</TH>
                  <TH>Recorded</TH>
                  <TH align="right">Amount</TH>
                  {undoes && <ActionsHead />}
                </tr>
              </THead>
              <TBody>
                {c.adjustments.map((a) => (
                  <TR key={a.id} muted={!!a.reversal}>
                    <TD>{adjustmentKindLabel[a.kind]}</TD>
                    <TD sx={{ maxWidth: 360 }}>
                      {a.reason}
                      {a.reversal && <ReversalNote verb="Taken back" reversal={a.reversal} />}
                    </TD>
                    <TD>
                      <DateTimeText iso={a.recorded_at} />
                      <Box sx={{ typography: "caption", color: "text.secondary" }}>{a.recorded_by.full_name}</Box>
                    </TD>
                    <TD align="right">
                      <Struck off={!!a.reversal} amount={a.amount} />
                    </TD>
                    {undoes && (
                      <TD align="right" sx={{ py: 0.75 }}>
                        {a.kind === "written_off" && !a.reversal && (
                          <Button size="sm" variant="ghost" onClick={() => setOpen({ undo: a })}>
                            Take back
                          </Button>
                        )}
                      </TD>
                    )}
                  </TR>
                ))}
              </TBody>
            </Table>
          </Section>
        )}

        {c.refunds.length > 0 && (
          <Section title="Given back to the payer">
            <Table label="Refunds to the payer">
              <THead>
                <tr>
                  <TH>Refund</TH>
                  <TH>Method</TH>
                  <TH>Given back</TH>
                  <TH align="right">Amount</TH>
                  {refunds && <ActionsHead />}
                </tr>
              </THead>
              <TBody>
                {c.refunds.map((r) => (
                  <TR key={r.id} muted={!!r.reversal}>
                    <TD>
                      <Ident>{r.number}</Ident>
                      {r.reversal && <ReversalNote verb="Reversed" reversal={r.reversal} />}
                    </TD>
                    <TD>
                      {paymentMethodLabel[r.method]}
                      <Box sx={{ typography: "caption", color: "text.secondary" }}>{r.reference}</Box>
                    </TD>
                    <TD>
                      <DateTimeText iso={r.refunded_at} />
                      <Box sx={{ typography: "caption", color: "text.secondary" }}>{r.refunded_by.full_name}</Box>
                    </TD>
                    <TD align="right">
                      <Struck off={!!r.reversal} amount={r.amount} />
                    </TD>
                    {refunds && (
                      <TD align="right" sx={{ py: 0.75 }}>
                        {!r.reversal && (
                          <Button size="sm" variant="ghost" onClick={() => setOpen({ reverse: r })} disabledReason={own ? OWN_CLAIM : null}>
                            Reverse
                          </Button>
                        )}
                      </TD>
                    )}
                  </TR>
                ))}
              </TBody>
            </Table>
          </Section>
        )}
      </Stack>

      {open === "adjust" && <AdjustDialog claim={c} own={own} onClose={close} />}
      {open === "refund" && <RefundPayerDialog claim={c} onClose={close} />}
      {open && typeof open === "object" && "undo" in open && (
        <ReasonDialog
          open
          onOpenChange={(o) => !o && close()}
          title="Take the write-off back?"
          consequence={
            <p>
              {c.payer.name} will owe <MoneyText amount={open.undo.amount} strong /> on {c.number} again. Do this when it pays after all, then
              record its payment.
            </p>
          }
          confirmLabel="Take it back"
          tone="primary"
          onConfirm={(reason) => reverse(`adjustments/${open.undo.id}/reversal`, reason, "Write-off taken back")}
        />
      )}
      {open && typeof open === "object" && "reverse" in open && (
        <ReasonDialog
          open
          onOpenChange={(o) => !o && close()}
          title={`Reverse refund ${open.reverse.number}?`}
          consequence={
            <p>
              For money that never went out, or was entered wrongly. {c.payer.name} will count as having paid{" "}
              <MoneyText amount={open.reverse.amount} strong /> again, and what the refund put on the patient or wrote off is undone.
            </p>
          }
          confirmLabel="Reverse refund"
          onConfirm={(reason) => reverse(`refunds/${open.reverse.id}/reversal`, reason, "Refund reversed")}
        />
      )}
    </>
  );
}

function ActionsHead() {
  return (
    <TH>
      <Box component="span" sx={visuallyHidden}>
        Actions
      </Box>
    </TH>
  );
}

function Struck({ off, amount }: { off: boolean; amount: string }) {
  return (
    <Box component="span" sx={off ? { textDecoration: "line-through" } : undefined}>
      <MoneyText amount={amount} />
    </Box>
  );
}

const kindHint: Record<AdjustmentKind, string> = {
  back_to_patient: "The patient owes it again. Also use this to undo a claim made by mistake.",
  written_off: "Nobody pays it: the hospital loses the money.",
};

/** Who carries money the payer won't pay. A write-off needs `billing:discount`. */
function KindField({ id, value, onChange, noWriteOff }: { id: string; value: AdjustmentKind; onChange: (k: AdjustmentKind) => void; noWriteOff: string | null }) {
  return (
    <Field label="Who pays it now" htmlFor={id} hint={noWriteOff ? `${kindHint[value]} ${noWriteOff}` : kindHint[value]} required>
      <Select {...fieldAria(id, undefined, true)} value={value} onChange={(e) => onChange(e.target.value as AdjustmentKind)}>
        {options(adjustmentKindLabel).map((o) => (
          <option key={o.value} value={o.value} disabled={o.value === "written_off" && !!noWriteOff}>
            {o.value === "written_off" ? "Nobody: write it off" : "The patient"}
          </option>
        ))}
      </Select>
    </Field>
  );
}

const reasonProblem = (r: string) => (r.trim().length < 3 ? "Give a reason of at least 3 characters." : null);

/** What the payer refuses: back to the patient, or written off (guide 3.9). */
function AdjustDialog({ claim: c, own, onClose }: { claim: Claim; own: boolean; onClose: () => void }) {
  const { can } = useAuth();
  const refresh = useRefreshMoney();
  const [kind, setKind] = useState<AdjustmentKind>("back_to_patient");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [problems, setProblems] = useState<{ amount?: string | null; reason?: string | null }>({});
  const [top, setTop] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState(false);

  const save = async () => {
    setTop(null);
    const typed = amount.trim() ? positiveAmount(amount) : null;
    const found = {
      amount:
        amount.trim() && !typed
          ? "Enter an amount above zero, or leave it empty."
          : typed && toCents(typed) > toCents(c.outstanding)
            ? `At most ${formatMoney(c.outstanding)}: what is outstanding.`
            : null,
      reason: reasonProblem(reason),
    };
    setProblems(found);
    if (found.amount || found.reason) return;
    setBusy(true);
    try {
      await api.post<Claim>(`/claims/${c.id}/adjustments`, { kind, amount: typed ?? undefined, reason: reason.trim() });
      toast.success(kind === "written_off" ? "Written off" : "Handed back to the patient");
      onClose();
    } catch (err) {
      if (wasLost(err)) setGone(true);
      else setTop(err);
    } finally {
      refresh(c.invoice.id);
      setBusy(false);
    }
  };

  if (gone) return <CheckFirst what="the change" where="this claim" onClose={onClose} />;
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${c.payer.name} won't pay`}
      description={
        <>
          <MoneyText amount={c.outstanding} strong /> is outstanding on {c.number}.
        </>
      }
      size="md"
      dismissable={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant={kind === "written_off" ? "danger" : "primary"} onClick={save} loading={busy}>
            {kind === "written_off" ? "Write it off" : "Hand it back"}
          </Button>
        </>
      }
    >
      <Stack spacing={2}>
        <FormError error={top} />
        <KindField
          id="adj-kind"
          value={kind}
          onChange={setKind}
          noWriteOff={own ? "You made this claim, so someone else has to write it off." : can("billing:discount") ? null : "Writing off needs permission to give discounts."}
        />
        <Field label="Amount" htmlFor="adj-amount" error={problems.amount ?? undefined} hint="Leave empty for all that is outstanding." optional>
          <Input
            {...fieldAria("adj-amount", problems.amount ?? undefined, true)}
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            sx={{ fontVariantNumeric: "tabular-nums" }}
          />
        </Field>
        <Field label="Reason" htmlFor="adj-reason" error={problems.reason ?? undefined} required>
          <Textarea {...fieldAria("adj-reason", problems.reason ?? undefined)} rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </Stack>
    </Dialog>
  );
}

/** Money going back to the payer, and who owes it now (`claims:settle` and `billing:refund`). */
function RefundPayerDialog({ claim: c, onClose }: { claim: Claim; onClose: () => void }) {
  const { can } = useAuth();
  const refresh = useRefreshMoney();
  const [kind, setKind] = useState<AdjustmentKind>("back_to_patient");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<FormPaymentMethod>("bank_transfer");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [problems, setProblems] = useState<{ amount?: string | null; reference?: string | null; reason?: string | null }>({});
  const [top, setTop] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState(false);

  const save = async () => {
    setTop(null);
    const typed = positiveAmount(amount);
    const found = {
      amount: !typed ? "Enter an amount above zero." : toCents(typed) > toCents(c.received) ? `At most ${formatMoney(c.received)}: what the payer has in this claim.` : null,
      reference: reference.trim() ? null : "The transfer or cheque number.",
      reason: reasonProblem(reason),
    };
    setProblems(found);
    if (found.amount || found.reference || found.reason) return;
    setBusy(true);
    try {
      const after = await api.post<Claim>(`/claims/${c.id}/refunds`, {
        amount: typed,
        kind,
        method,
        reference: reference.trim(),
        reason: reason.trim(),
      });
      toast.success(`Refund ${after.refunds.at(-1)?.number ?? ""} recorded`);
      onClose();
    } catch (err) {
      if (wasLost(err)) setGone(true);
      else setTop(err);
    } finally {
      refresh(c.invoice.id);
      setBusy(false);
    }
  };

  if (gone) return <CheckFirst what="the refund" where="this claim's refunds" onClose={onClose} />;
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Give money back to ${c.payer.name}`}
      description={
        <>
          It has paid <MoneyText amount={c.received} strong /> towards {c.number}.
        </>
      }
      size="md"
      dismissable={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="danger" onClick={save} loading={busy}>
            Record the refund
          </Button>
        </>
      }
    >
      <Stack spacing={2}>
        <FormError error={top} />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
          <Field label="Amount" htmlFor="pr-amount" error={problems.amount ?? undefined} required>
            <Input
              {...fieldAria("pr-amount", problems.amount ?? undefined)}
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              sx={{ fontVariantNumeric: "tabular-nums" }}
            />
          </Field>
          <Field label="Method" htmlFor="pr-method" hint="A cheque counts as a bank transfer." required>
            <Select {...fieldAria("pr-method", undefined, true)} value={method} onChange={(e) => setMethod(e.target.value as FormPaymentMethod)}>
              {PAYER_METHODS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
        </Box>
        <Field label="Reference" htmlFor="pr-ref" error={problems.reference ?? undefined} required>
          <Input {...fieldAria("pr-ref", problems.reference ?? undefined)} maxLength={100} autoComplete="off" value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
        <KindField id="pr-kind" value={kind} onChange={setKind} noWriteOff={can("billing:discount") ? null : "Writing off needs permission to give discounts."} />
        <Field label="Reason" htmlFor="pr-reason" error={problems.reason ?? undefined} required>
          <Textarea {...fieldAria("pr-reason", problems.reason ?? undefined)} rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </Stack>
    </Dialog>
  );
}
