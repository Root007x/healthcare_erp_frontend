"use client";

import type { HTMLAttributes, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * Ruled record tables: hairlines between rows, no zebra, no cards. Wide tables scroll
 * inside their own box so the page never scrolls sideways (the box is positioned, so
 * sr-only header cells stay inside it). Pass `label` for a table that can be wider than
 * its column: the box becomes a named, focusable region keyboard users can scroll.
 */
export function Table({
  children,
  className,
  label,
  ...rest
}: HTMLAttributes<HTMLTableElement> & { label?: string }) {
  return (
    <div
      className="relative -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0"
      {...(label ? { role: "region", "aria-label": label, tabIndex: 0 } : {})}
    >
      <table className={cn("w-full border-collapse text-sm", className)} {...rest}>
        {children}
      </table>
    </div>
  );
}

export function THead({ children }: { children: ReactNode }) {
  return <thead className="border-b border-rule-strong text-left">{children}</thead>;
}

export function TBody({ children }: { children: ReactNode }) {
  return <tbody className="[&>tr]:border-b [&>tr]:border-rule [&>tr:last-child]:border-b-0">{children}</tbody>;
}

export function TR({
  children,
  className,
  onClick,
  muted,
  ...rest
}: HTMLAttributes<HTMLTableRowElement> & { muted?: boolean }) {
  return (
    <tr
      className={cn(
        onClick && "cursor-pointer hover:bg-paper",
        muted && "text-ink-3",
        className,
      )}
      onClick={onClick}
      {...rest}
    >
      {children}
    </tr>
  );
}

export function TH({ children, className, align, ...rest }: ThHTMLAttributes<HTMLTableCellElement> & { align?: "right" }) {
  return (
    <th
      scope="col"
      className={cn(
        "whitespace-nowrap px-3 py-2 text-xs font-semibold text-ink-2 first:pl-0 last:pr-0",
        align === "right" && "text-right",
        className,
      )}
      {...rest}
    >
      {children}
    </th>
  );
}

export function TD({ children, className, align, ...rest }: TdHTMLAttributes<HTMLTableCellElement> & { align?: "right" }) {
  return (
    <td
      className={cn("px-3 py-2.5 align-top first:pl-0 last:pr-0", align === "right" && "text-right tabular", className)}
      {...rest}
    >
      {children}
    </td>
  );
}

/** Paged lists carry only `total`; offset and limit live in the client (guide 6.7). */
export function Pagination({
  offset,
  limit,
  total,
  onChange,
  noun = "results",
}: {
  offset: number;
  limit: number;
  total: number;
  onChange: (offset: number) => void;
  noun?: string;
}) {
  if (total === 0) return null;
  const from = offset + 1;
  const to = Math.min(offset + limit, total);
  const page = Math.floor(offset / limit) + 1;
  const pages = Math.max(1, Math.ceil(total / limit));
  return (
    <nav className="flex items-center justify-between gap-3 pt-3 text-sm text-ink-2" aria-label="Pagination">
      <p className="tabular">
        {from}–{to} of {total.toLocaleString()} {noun}
      </p>
      {pages > 1 && (
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="inline-flex size-8 items-center justify-center rounded-md hover:bg-paper-2 disabled:opacity-40"
            onClick={() => onChange(Math.max(0, offset - limit))}
            disabled={offset === 0}
            aria-label="Previous page"
          >
            <ChevronLeft className="size-4" />
          </button>
          <span className="tabular px-1">
            Page {page} of {pages}
          </span>
          <button
            type="button"
            className="inline-flex size-8 items-center justify-center rounded-md hover:bg-paper-2 disabled:opacity-40"
            onClick={() => onChange(offset + limit)}
            disabled={to >= total}
            aria-label="Next page"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      )}
    </nav>
  );
}
