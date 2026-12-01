"use client";

import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import type { UseQueryResult } from "@tanstack/react-query";
import { isApiError } from "@/api/client";
import { ErrorNotice, LoadingBlock } from "@/components/ui";
import { visuallyHidden } from "@/theme/visuallyHidden";

/**
 * One dashboard block: a heading, then a chart, its own states and the same numbers as a
 * hidden table for screen readers. A report the account may not read (403) hides the whole
 * card; one that fails shows the error and a retry here, so the rest of the page stays.
 */
export function ChartCard({
  title,
  subtitle,
  action,
  query,
  isEmpty = false,
  emptyText,
  summary,
  table,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  query?: Pick<UseQueryResult<unknown>, "isPending" | "error" | "data" | "refetch">;
  isEmpty?: boolean;
  emptyText?: string;
  /** Read out in place of the drawing. */
  summary?: string;
  /** The chart's numbers as a table; kept off screen. */
  table?: ReactNode;
  children?: ReactNode;
}) {
  if (query?.error && isApiError(query.error) && query.error.status === 403) return null;

  let body: ReactNode;
  if (query && query.isPending) body = <LoadingBlock label={`Loading ${title.toLowerCase()}`} />;
  else if (query && !query.data) body = <ErrorNotice error={query.error} onRetry={() => query.refetch()} compact />;
  else if (isEmpty)
    body = (
      <Box
        component="p"
        sx={{ m: 0, py: 5, textAlign: "center", borderRadius: "8px", bgcolor: "background.default", typography: "body2", color: "text.secondary" }}
      >
        {emptyText}
      </Box>
    );
  else if (summary === undefined) body = children;
  else
    body = (
      <>
        <Box role="img" aria-label={summary}>
          {children}
        </Box>
        {table && <Box sx={visuallyHidden}>{table}</Box>}
      </>
    );

  return (
    <Card component="section" aria-label={title} sx={{ p: { xs: 2, sm: 3 }, display: "flex", flexDirection: "column", gap: 2 }}>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between", columnGap: 2, rowGap: 0.5 }}>
        <Box sx={{ minWidth: 0 }}>
          <Box component="h2" sx={{ m: 0, typography: "h2" }}>
            {title}
          </Box>
          {subtitle && (
            <Box component="p" sx={{ m: 0, mt: 0.25, typography: "body2", color: "text.secondary" }}>
              {subtitle}
            </Box>
          )}
        </Box>
        {action}
      </Box>
      {query?.error && query.data ? <ErrorNotice error={query.error} onRetry={() => query.refetch()} compact /> : null}
      {body}
    </Card>
  );
}

/** A plain table for the hidden copy of a chart's numbers. */
export function HiddenTable({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <table>
      <caption>{caption}</caption>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h} scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (j === 0 ? <th key={j} scope="row">{c}</th> : <td key={j}>{c}</td>))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
