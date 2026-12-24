"use client";

import { useState, type ReactNode } from "react";
import { openPdf } from "@/api/client";
import { Button, apiErrorToast } from "@/components/ui";
import PrintRounded from "@mui/icons-material/PrintRounded";

/**
 * Opens one of the API's printouts (guide 3.14: invoices, receipts, prescriptions, lab and
 * imaging reports) in a new tab, where the browser's viewer prints it. Reading it is safe
 * to repeat, so a failure only says why.
 */
export function PdfButton({
  path,
  filename,
  children,
  variant,
  disabledReason,
  query,
}: {
  /** API path, e.g. `/invoices/{id}/pdf`. */
  path: string;
  /** Used when the browser blocks the new tab and the file downloads instead. */
  filename: string;
  children: ReactNode;
  variant?: "primary" | "secondary";
  disabledReason?: string | null;
  /** E.g. a statement's period. */
  query?: Record<string, string | undefined>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant={variant}
      icon={<PrintRounded sx={{ fontSize: 16 }} />}
      loading={busy}
      disabledReason={disabledReason}
      onClick={async () => {
        setBusy(true);
        try {
          await openPdf(path, filename, query);
        } catch (e) {
          apiErrorToast(e, "The printout couldn't be opened.");
        } finally {
          setBusy(false);
        }
      }}
    >
      {children}
    </Button>
  );
}
