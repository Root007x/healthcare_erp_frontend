"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Box from "@mui/material/Box";

const noopSubscribe = () => () => {};

/**
 * Printing: the app shell isn't print-aware, so each printable document (invoice,
 * receipt) is rendered into its own block at the end of <body>. On paper only that
 * block shows; everything else, including open dialogs and the sidebar, is hidden.
 * An `exclusive` block (a receipt dialog over an invoice) wins over the others.
 */
const PRINT_CSS = `
.billing-print-root { display: none; }
@media print {
  @page { margin: 10mm; }
  html, body { background: #fff !important; }
  body > :not(.billing-print-root) { display: none !important; }
  body > .billing-print-root { display: block !important; }
  .billing-print-root, .billing-print-root * { color: #000 !important; }
  body:has(> .billing-print-root[data-exclusive]) > .billing-print-root:not([data-exclusive]) { display: none !important; }
  .billing-print-root table { page-break-inside: auto; }
  .billing-print-root tr { page-break-inside: avoid; }
}
`;

export function PrintSheet({ children, exclusive }: { children: ReactNode; exclusive?: boolean }) {
  // Client-only: the portal target exists after hydration.
  const mounted = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  if (!mounted) return null;
  return createPortal(
    <div className="billing-print-root" data-exclusive={exclusive ? "" : undefined}>
      <style>{PRINT_CSS}</style>
      {children}
    </div>,
    document.body,
  );
}

/** A narrow layout that fits 80 mm thermal rolls and sits neatly at the top of A4. */
export function ReceiptPaper({ children }: { children: ReactNode }) {
  return (
    <Box sx={{ mx: "auto", width: "100%", maxWidth: "76mm", fontSize: "10pt", lineHeight: 1.375, color: "#000" }}>
      {children}
    </Box>
  );
}

export function PrintRow({ label, children, strong }: { label: ReactNode; children: ReactNode; strong?: boolean }) {
  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "baseline",
        justifyContent: "space-between",
        gap: 1.5,
        py: 0.25,
        fontWeight: strong ? 500 : undefined,
      }}
    >
      <span>{label}</span>
      <Box component="span" sx={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
        {children}
      </Box>
    </Box>
  );
}

export function printNow() {
  // Let React commit the print block before the dialog opens.
  requestAnimationFrame(() => window.print());
}
