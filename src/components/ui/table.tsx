"use client";

import type { HTMLAttributes, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from "react";
import Box from "@mui/material/Box";
import MuiIconButton from "@mui/material/IconButton";
import MuiTable from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import type { SxProps, Theme } from "@mui/material/styles";
import ChevronLeftRounded from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightRounded from "@mui/icons-material/ChevronRightRounded";

type Sx = { sx?: SxProps<Theme> };
const list = (sx?: SxProps<Theme>) => (Array.isArray(sx) ? sx : sx ? [sx] : []);

/** The record's edge: no inset on the first and last column (the panel already pads). */
const edge = { "&:first-of-type": { pl: 0 }, "&:last-of-type": { pr: 0 } } as const;

/**
 * Ruled record tables: hairlines between rows, no zebra. Wide tables scroll inside their
 * own box so the page never scrolls sideways (the box is positioned, so visually hidden
 * header cells stay inside it). Pass `label` for a table that can be wider than its
 * column: the box becomes a named, focusable region keyboard users can scroll.
 */
export function Table({
  children,
  className,
  label,
  sx,
  ...rest
}: HTMLAttributes<HTMLTableElement> & { label?: string } & Sx) {
  return (
    <Box
      sx={{ position: "relative", overflowX: "auto", mx: { xs: -2, sm: 0 }, px: { xs: 2, sm: 0 } }}
      {...(label ? { role: "region", "aria-label": label, tabIndex: 0 } : {})}
    >
      <MuiTable size="small" className={className} sx={sx} {...rest}>
        {children}
      </MuiTable>
    </Box>
  );
}

export function THead({ children }: { children: ReactNode }) {
  return <TableHead>{children}</TableHead>;
}

export function TBody({ children }: { children: ReactNode }) {
  return <TableBody sx={{ "& > tr:last-of-type > td": { borderBottom: 0 } }}>{children}</TableBody>;
}

/**
 * A row. `muted`: an inactive or cancelled record, greyed. `marker`: the patient with the
 * doctor now (rule 2), on the marker container; it keeps that fill on hover, bordered
 * controls in it take the `text.muted` boundary (`outline` is under 3:1 there), and its
 * status chip sits on the surface.
 */
export function TR({
  children,
  className,
  onClick,
  muted,
  marker,
  sx,
  ...rest
}: HTMLAttributes<HTMLTableRowElement> & { muted?: boolean; marker?: boolean } & Sx) {
  return (
    <TableRow
      hover={!!onClick}
      className={className}
      onClick={onClick}
      sx={[
        !!onClick && { cursor: "pointer" },
        !!muted && { "& > td": { color: "text.muted" } },
        !!marker && {
          bgcolor: "marker.container",
          "&.MuiTableRow-hover:hover": { bgcolor: "marker.container" },
          "& .MuiOutlinedInput-notchedOutline, & .MuiButton-outlined": { borderColor: "text.muted" },
          // The "With the doctor" chip shares the row's fill and would lose its shape;
          // on the surface its marker-ink dot keeps 3.5:1.
          "& .MuiChip-root": { bgcolor: "background.paper" },
        },
        ...list(sx),
      ]}
      {...rest}
    >
      {children}
    </TableRow>
  );
}

export function TH({
  children,
  className,
  align,
  sx,
  ...rest
}: Omit<ThHTMLAttributes<HTMLTableCellElement>, "align"> & { align?: "right" } & Sx) {
  return (
    <TableCell
      component="th"
      scope="col"
      align={align}
      className={className}
      sx={[edge, ...list(sx)]}
      {...rest}
    >
      {children}
    </TableCell>
  );
}

export function TD({
  children,
  className,
  align,
  sx,
  ...rest
}: Omit<TdHTMLAttributes<HTMLTableCellElement>, "align"> & { align?: "right" } & Sx) {
  return (
    <TableCell
      align={align}
      className={className}
      sx={[{ py: 1.25, verticalAlign: "top" }, edge, ...list(sx)]}
      {...rest}
    >
      {children}
    </TableCell>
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
    <Box
      component="nav"
      aria-label="Pagination"
      sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1.5, pt: 1.5, typography: "body2", color: "text.secondary", fontVariantNumeric: "tabular-nums" }}
    >
      <Box component="p" sx={{ m: 0 }}>
        {from}–{to} of {total.toLocaleString()} {noun}
      </Box>
      {pages > 1 && (
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
          <MuiIconButton
            onClick={() => onChange(Math.max(0, offset - limit))}
            disabled={offset === 0}
            aria-label="Previous page"
          >
            <ChevronLeftRounded fontSize="small" />
          </MuiIconButton>
          <Box component="span" sx={{ px: 0.5 }}>
            Page {page} of {pages}
          </Box>
          <MuiIconButton onClick={() => onChange(offset + limit)} disabled={to >= total} aria-label="Next page">
            <ChevronRightRounded fontSize="small" />
          </MuiIconButton>
        </Box>
      )}
    </Box>
  );
}
