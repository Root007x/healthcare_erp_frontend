"use client";

import type { ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isApiError } from "@/api/client";
import type { ClaimStatus, InvoiceClaim, Reversal } from "@/api/types";
import { Button, DateTimeText, Dialog, Notice, StatusMark, type Tone } from "@/components/ui";
import { ReloadCheck } from "@/components/ReloadCheck";
import { invalidateAfterMoney } from "@/features/billing/api";
import { claimStatusLabel } from "@/lib/labels";
import { PAYMENT_METHODS } from "@/lib/moneyFields";
import Box from "@mui/material/Box";

const tone: Record<ClaimStatus, Tone> = { open: "caution", settled: "scrub", handed_back: "muted" };

export function ClaimStatusMark({ status }: { status: ClaimStatus }) {
  return <StatusMark tone={tone[status]}>{claimStatusLabel[status]}</StatusMark>;
}

/** Payers never pay, or are paid back, in cash; a cheque goes down as a bank transfer (guide 3.9). */
export const PAYER_METHODS = PAYMENT_METHODS.filter((m) => m.value !== "cash");

/**
 * Nobody settles their own claim (guide 3.9). The screen knows who made it; whoever last
 * set the policy is refused by the server, by name of the claim.
 */
export const isOwnClaim = (c: Pick<InvoiceClaim, "claimed_by">, userId: string | undefined) => !!userId && c.claimed_by.id === userId;
export const OWN_CLAIM = "You made this claim, so someone else has to settle it.";

export const wasLost = (err: unknown) => isApiError(err) && err.networkError;

/** After any write on a claim or a payer's payment: the invoice, balances, claims and reports. */
export function useRefreshMoney() {
  const qc = useQueryClient();
  return (invoiceId?: string) => invalidateAfterMoney(qc, invoiceId);
}

/** The answer never came: it may be on record already, so it is never sent again (guide 9.3). */
export function CheckFirst({ what, where, onClose }: { what: string; where: ReactNode; onClose: () => void }) {
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title="Check before trying again"
      size="sm"
      footer={
        <Button variant="primary" onClick={onClose} autoFocus>
          Check what is on record
        </Button>
      }
    >
      <Notice tone="caution" live="assertive" title={`We couldn't confirm ${what}`}>
        The connection dropped before the server answered, so it may or may not have been recorded.{" "}
          <ReloadCheck>Close this and look at {where}, just reloaded, before recording it again.</ReloadCheck>
      </Notice>
    </Dialog>
  );
}

/** "Taken back 3 Dec, 14:02 by Nadia Islam: wrong claim". */
export function ReversalNote({ verb, reversal }: { verb: string; reversal: Reversal }) {
  return (
    <Box sx={{ typography: "caption", color: "text.secondary" }}>
      {verb} <DateTimeText iso={reversal.reversed_at} /> by {reversal.reversed_by.full_name}: {reversal.reason}
    </Box>
  );
}
