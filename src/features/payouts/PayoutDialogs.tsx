"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, isApiError } from "@/api/client";
import { useHandlesCash } from "@/api/cashShifts";
import { toCents } from "@/lib/money";
import type { DoctorEarnings, DoctorPayout } from "@/api/types";
import { PdfButton } from "@/components/print/PdfButton";
import {
  Button,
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
  Person,
  Select,
  Table,
  TBody,
  TD,
  Textarea,
  TH,
  THead,
  TR,
  fieldAria,
} from "@/components/ui";
import { ReloadCheck } from "@/components/ReloadCheck";
import { CashShiftNotice } from "@/features/cash-shifts/MyShift";
import { paymentMethodLabel } from "@/lib/labels";
import { PAYMENT_METHODS, type FormPaymentMethod } from "@/lib/moneyFields";
import { invalidatePayouts, usePayout } from "./api";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";

const statement = (p: Pick<DoctorPayout, "id" | "number">, primary?: boolean) => (
  <PdfButton path={`/doctor-payouts/${p.id}/pdf`} filename={`${p.number}.pdf`} variant={primary ? "primary" : undefined}>
    Print statement
  </PdfButton>
);

/**
 * Pays a doctor everything earned until now (guide 3.9: no partial payout). Never resent
 * after a lost answer: the page reloads and the user looks at the payouts first.
 */
export function PayDoctorDialog({ earnings: e, onClose }: { earnings: DoctorEarnings; onClose: () => void }) {
  const qc = useQueryClient();
  const handlesCash = useHandlesCash();
  const [method, setMethod] = useState<FormPaymentMethod>("bank_transfer");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [lost, setLost] = useState(false);
  const [done, setDone] = useState<DoctorPayout | null>(null);

  const pay = async () => {
    setBusy(true);
    setError(null);
    try {
      setDone(
        await api.post<DoctorPayout>(`/doctors/${e.doctor.id}/payouts`, {
          method,
          reference: reference.trim() || undefined,
          note: note.trim() || undefined,
        }),
      );
    } catch (err) {
      if (isApiError(err) && err.networkError) setLost(true);
      else setError(err);
    } finally {
      invalidatePayouts(qc);
      setBusy(false);
    }
  };

  if (lost)
    return (
      <Dialog
        open
        onOpenChange={onClose}
        title="Check before trying again"
        size="sm"
        footer={
          <Button variant="primary" onClick={onClose} autoFocus>
            Check the payouts
          </Button>
        }
      >
        <Notice tone="caution" live="assertive" title="We couldn't confirm the payout">
          The connection dropped before the server answered, so it may or may not have been recorded.{" "}
          <ReloadCheck>Look at the payouts, which have just been reloaded, before paying again.</ReloadCheck>
        </Notice>
      </Dialog>
    );

  if (done)
    return (
      <Dialog
        open
        onOpenChange={onClose}
        title={
          <>
            Payout <Ident>{done.number}</Ident> recorded
          </>
        }
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            {statement(done, true)}
          </>
        }
      >
        <Box sx={{ typography: "body2" }}>
          <MoneyText amount={done.amount} strong /> paid to {done.doctor.full_name}. The statement has lines for both of you to sign.
        </Box>
      </Dialog>
    );

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Pay ${e.doctor.full_name}`}
      size="sm"
      dismissable={!busy}
      confirmDiscard={!!reference || !!note}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={pay}
            loading={busy}
            disabledReason={toCents(e.total) > 0n ? null : "Nothing is owed to this doctor now."}
          >
            Record payout
          </Button>
        </>
      }
    >
      <Stack spacing={2}>
        <FormError error={error} />
        <div>
          <MoneyText amount={e.total} strong sx={{ typography: "h1" }} />
          <Box sx={{ typography: "body2", color: "text.secondary" }}>
            Everything earned until now, {e.lines.length === 1 ? "one share" : `${e.lines.length} shares`}. A payout can&apos;t be split or
            taken back.
          </Box>
        </div>
        <Field label="Method" htmlFor="payout-method">
          <Select id="payout-method" value={method} onChange={(ev) => setMethod(ev.target.value as FormPaymentMethod)}>
            {PAYMENT_METHODS.filter((m) => handlesCash || m.value !== "cash").map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </Select>
        </Field>
        {method === "cash" && <CashShiftNotice direction="out" />}
        <Field label="Reference" htmlFor="payout-ref" hint="The bank transfer's or cheque's number." optional>
          <Input {...fieldAria("payout-ref", undefined, true)} maxLength={100} autoComplete="off" value={reference} onChange={(ev) => setReference(ev.target.value)} />
        </Field>
        <Field label="Note" htmlFor="payout-note" hint="Printed on the statement." optional>
          <Textarea {...fieldAria("payout-note", undefined, true)} rows={2} maxLength={500} value={note} onChange={(ev) => setNote(ev.target.value)} />
        </Field>
      </Stack>
    </Dialog>
  );
}

/** One payout with the shares it paid, and its statement to print. */
export function PayoutDialog({ payoutId, onClose }: { payoutId: string; onClose: () => void }) {
  const { data: p, error, refetch } = usePayout(payoutId);
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={p ? <>Payout <Ident>{p.number}</Ident></> : "Payout"}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          {p && statement(p)}
        </>
      }
    >
      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : !p ? (
        <LoadingBlock label="Loading the payout" />
      ) : (
        <Stack spacing={2.5}>
          <KeyValues
            items={[
              { label: "Doctor", value: p.doctor.full_name },
              { label: "Amount", value: <MoneyText amount={p.amount} strong /> },
              { label: "Paid", value: <><DateTimeText iso={p.paid_at} /> by <Person person={p.paid_by} /></> },
              { label: "Method", value: p.reference ? `${paymentMethodLabel[p.method]}, ${p.reference}` : paymentMethodLabel[p.method] },
              ...(p.note ? [{ label: "Note", value: p.note, wide: true }] : []),
            ]}
          />
          <Table label="Shares paid">
            <THead>
              <tr>
                <TH>Invoice</TH>
                <TH>For</TH>
                <TH align="right">Share</TH>
              </tr>
            </THead>
            <TBody>
              {p.lines.map((l) => (
                <TR key={l.invoice_item_id}>
                  <TD>
                    <Ident>{l.invoice_number}</Ident>
                  </TD>
                  <TD>{l.description}</TD>
                  <TD align="right">
                    <MoneyText amount={l.share} />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Stack>
      )}
    </Dialog>
  );
}
