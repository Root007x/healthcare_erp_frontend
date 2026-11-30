"use client";

import type { ReactNode } from "react";
import { Button, ErrorNotice, LoadingBlock, Notice } from "@/components/ui";
import Box from "@mui/material/Box";

/**
 * After a money write whose response was lost (guide 9.3): it may or may not have been
 * recorded, so nothing is sent again until the person has checked what is on record.
 * Shared by taking a payment, refunding and issuing an invoice.
 */
export function UnconfirmedWrite({
  title,
  children,
  reloadError,
  checking,
  checkingLabel,
  onReload,
  reloading,
  record,
  actions,
}: {
  /** "We couldn't confirm the payment" */
  title: string;
  /** Why it matters, in a sentence or two. */
  children: ReactNode;
  /** The reload failed: its sentence and reference replace the record. */
  reloadError?: unknown;
  /** The record is still being reloaded. */
  checking: boolean;
  checkingLabel: string;
  onReload: () => void;
  reloading?: boolean;
  /** What is on record now, to compare with what was just tried. */
  record: ReactNode;
  /** Close, "Take the payment again", "None of these is it". */
  actions?: ReactNode;
}) {
  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
      <Notice
        tone="caution"
        live="assertive"
        title={title}
        action={
          <Button size="sm" variant="ghost" onClick={onReload} loading={reloading}>
            Reload
          </Button>
        }
      >
        {children}
      </Notice>
      {reloadError ? (
        <ErrorNotice error={reloadError} onRetry={onReload} compact />
      ) : checking ? (
        <LoadingBlock label={checkingLabel} sx={{ py: 2 }} />
      ) : (
        record
      )}
      {actions && (
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: 1,
            borderTop: 1,
            borderColor: "divider",
            pt: 1.5,
          }}
        >
          {actions}
        </Box>
      )}
    </Box>
  );
}
