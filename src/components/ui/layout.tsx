"use client";

import NextLink from "next/link";
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import MuiLink from "@mui/material/Link";
import MuiTab, { type TabProps as MuiTabProps } from "@mui/material/Tab";
import MuiTabs from "@mui/material/Tabs";
import type { SxProps, Theme } from "@mui/material/styles";
import ArrowBackRounded from "@mui/icons-material/ArrowBackRounded";

type Sx = { sx?: SxProps<Theme> };
const list = (sx?: SxProps<Theme>) => (Array.isArray(sx) ? sx : sx ? [sx] : []);

export function PageHeader({
  title,
  description,
  actions,
  back,
  meta,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  back?: { href: string; label: string };
  meta?: ReactNode;
}) {
  return (
    <Box component="header" sx={{ mb: 3 }}>
      {back && (
        <MuiLink
          component={NextLink}
          href={back.href}
          underline="hover"
          sx={{ mb: 1, display: "inline-flex", alignItems: "center", gap: 0.5, typography: "body2", color: "text.secondary", "&:hover": { color: "text.primary" } }}
        >
          <ArrowBackRounded sx={{ fontSize: 16 }} aria-hidden /> {back.label}
        </MuiLink>
      )}
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", columnGap: 3, rowGap: 1.5 }}>
        <Box sx={{ minWidth: 0 }}>
          <Box component="h1" sx={{ m: 0, typography: "h1", color: "text.primary" }}>
            {title}
          </Box>
          {description && (
            <Box component="p" sx={{ mt: 0.5, mb: 0, maxWidth: "70ch", color: "text.secondary" }}>
              {description}
            </Box>
          )}
          {meta && (
            <Box sx={{ mt: 1, display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 2, rowGap: 0.5, typography: "body2", color: "text.secondary" }}>
              {meta}
            </Box>
          )}
        </Box>
        {actions && <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>{actions}</Box>}
      </Box>
    </Box>
  );
}

/** A titled group on a page: an outlined Material card. Panels only when the grouping is real. */
export function Section({
  title,
  description,
  actions,
  children,
  className,
  panel = true,
  sx,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  panel?: boolean;
} & Sx) {
  const header = (title || actions) && (
    <Box sx={{ mb: 1.5, display: "flex", flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between", gap: 1 }}>
      <div>
        {title && (
          <Box component="h2" sx={{ m: 0, typography: "h2", color: "text.primary" }}>
            {title}
          </Box>
        )}
        {description && (
          <Box component="p" sx={{ mt: 0.25, mb: 0, typography: "body2", color: "text.secondary" }}>
            {description}
          </Box>
        )}
      </div>
      {actions && <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>{actions}</Box>}
    </Box>
  );
  if (!panel)
    return (
      <Box component="section" className={className} sx={[{ minWidth: 0 }, ...list(sx)]}>
        {header}
        {children}
      </Box>
    );
  return (
    <Card component="section" className={className} sx={[{ minWidth: 0, px: { xs: 2, sm: 2.5 }, py: 2 }, ...list(sx)]}>
      {header}
      {children}
    </Card>
  );
}

/** Space kept clear of the sticky app bar when lifting a field into view (56px plus a gap). */
const HEADER_CLEARANCE = 72;

/**
 * The save bar that stays at the bottom of a long form (the consultation editor). A
 * field reached with Tab never ends up behind it (WCAG 2.4.11/2.4.12): while the bar is
 * on screen it sets the page's scroll-padding-bottom to its height, and because Chrome
 * scrolls a text field only far enough to show its caret, it also lifts any focused
 * field the bar overlaps fully into view. Keep it to one row: put errors above it, not
 * inside. `status` is announced politely when it changes.
 *
 * Inside a padded Section, pull it to the panel's edges: sx={{ mx: { xs: -2, sm: -2.5 } }}.
 *
 * `context` is a line above the row that must stay in sight while the form scrolls
 * (the consultation's patient and allergies). It is not a live region, and it may
 * wrap; the bar's measured height, and so the scroll padding, follows it.
 */
export function StickyActionBar({
  status,
  context,
  children,
  className,
  sx,
}: {
  status?: ReactNode;
  context?: ReactNode;
  children: ReactNode;
  className?: string;
} & Sx) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const apply = () => {
      root.style.scrollPaddingBottom = `${Math.ceil(el.getBoundingClientRect().height) + 16}px`;
    };
    apply();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(apply);
    ro?.observe(el);

    let frame = 0;
    // Only keyboard focus: a field clicked with the pointer is already where the person
    // is looking, and moving the page under a pressed button would start a selection.
    let pointerAt = 0;
    const onPointerDown = () => {
      pointerAt = Date.now();
    };
    const onFocusIn = (e: FocusEvent) => {
      if (Date.now() - pointerAt < 500) return;
      const t = e.target;
      // Fields in dialogs and popovers don't scroll with the page.
      if (
        !(t instanceof HTMLElement) ||
        el.contains(t) ||
        t.closest("[role=dialog],[role=alertdialog],.MuiPopover-root,.MuiPopper-root")
      ) {
        return;
      }
      cancelAnimationFrame(frame);
      // Measure after the browser's own focus scrolling.
      frame = requestAnimationFrame(() => {
        const bar = el.getBoundingClientRect();
        const r = t.getBoundingClientRect();
        if (r.height === 0 || r.bottom <= bar.top - 8 || r.top >= bar.bottom) return;
        const room = bar.top - HEADER_CLEARANCE;
        // Fits: bring its bottom above the bar. Too tall: bring its top under the header.
        const delta = r.height + 16 <= room ? r.bottom - bar.top + 16 : r.top - HEADER_CLEARANCE;
        if (delta > 0) window.scrollBy({ top: delta });
      });
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("focusin", onFocusIn);

    return () => {
      ro?.disconnect();
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("focusin", onFocusIn);
      root.style.scrollPaddingBottom = "";
    };
  }, []);
  return (
    <Box
      ref={ref}
      className={className}
      sx={[
        {
          position: "sticky",
          bottom: 0,
          zIndex: 10,
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          columnGap: 1.5,
          rowGap: 1,
          borderTop: 1,
          borderColor: "divider",
          bgcolor: "background.paper",
          boxShadow: "0 -2px 8px -2px rgb(0 0 0 / 0.12)",
          px: { xs: 2, sm: 2.5 },
          py: 1.5,
        },
        ...list(sx),
      ]}
    >
      {context && <Box sx={{ width: "100%", minWidth: 0, typography: "body2" }}>{context}</Box>}
      <Box sx={{ minWidth: 0, typography: "body2" }} aria-live="polite">
        {status}
      </Box>
      <Box sx={{ ml: "auto", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>{children}</Box>
    </Box>
  );
}

export function Toolbar({ children, className, sx }: { children: ReactNode; className?: string } & Sx) {
  return (
    <Box className={className} sx={[{ mb: 2, display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: 1.5 }, ...list(sx)]}>
      {children}
    </Box>
  );
}

export function KeyValues({
  items,
  columns = 2,
  className,
  sx,
}: {
  items: { label: ReactNode; value: ReactNode; wide?: boolean }[];
  columns?: 1 | 2 | 3;
  className?: string;
} & Sx) {
  const cols = { 1: { xs: "1fr" }, 2: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))" }, 3: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", lg: "repeat(3, minmax(0, 1fr))" } }[columns];
  return (
    <Box component="dl" className={className} sx={[{ m: 0, display: "grid", gridTemplateColumns: cols, columnGap: 4, rowGap: 1.5 }, ...list(sx)]}>
      {items.map((it, i) => (
        <Box key={i} sx={{ minWidth: 0, ...(it.wide && { gridColumn: { sm: "1 / -1" } }) }}>
          <Box component="dt" sx={{ typography: "caption", color: "text.muted" }}>
            {it.label}
          </Box>
          <Box component="dd" sx={{ m: 0, mt: 0.25, overflowWrap: "break-word", color: "text.primary" }}>
            {it.value === null || it.value === undefined || it.value === "" ? (
              <Box component="span" sx={{ color: "text.muted" }}>
                Not recorded
              </Box>
            ) : (
              it.value
            )}
          </Box>
        </Box>
      ))}
    </Box>
  );
}

/*
 * Tabs keep the API the screens already use (`<Tabs value onValueChange>`, `<Tab value>`,
 * `<TabPanel value>`): a small context drives MUI's Tabs, panels render only while
 * active, and arrow keys select as they move (as before).
 */
const TabsContext = createContext<{ value: string; select: (v: string) => void; baseId: string } | null>(null);

function useTabs() {
  const ctx = useContext(TabsContext);
  if (!ctx) throw new Error("Tab components must be inside <Tabs>.");
  return ctx;
}

const slug = (v: string) => v.replace(/[^A-Za-z0-9_-]/g, "_");

export function Tabs({
  value,
  defaultValue,
  onValueChange,
  className,
  children,
  sx,
}: {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  className?: string;
  children: ReactNode;
} & Sx) {
  const [inner, setInner] = useState(defaultValue ?? "");
  const baseId = useId();
  const current = value ?? inner;
  const select = (v: string) => {
    if (value === undefined) setInner(v);
    onValueChange?.(v);
  };
  return (
    <TabsContext.Provider value={{ value: current, select, baseId }}>
      <Box className={className} sx={sx}>
        {children}
      </Box>
    </TabsContext.Provider>
  );
}

export function TabList({ children, label }: { children: ReactNode; label: string }) {
  const { value, select } = useTabs();
  return (
    <MuiTabs
      value={value || false}
      onChange={(_, v: string) => select(v)}
      aria-label={label}
      variant="scrollable"
      scrollButtons={false}
      selectionFollowsFocus
      sx={{ mb: 2.5, borderBottom: 1, borderColor: "divider" }}
    >
      {children}
    </MuiTabs>
  );
}

/** MUI's Tabs passes selection props to its children; they go straight to MUI's Tab. */
export function Tab({ value, children, ...injected }: { value: string; children: ReactNode } & Omit<MuiTabProps, "value" | "children">) {
  const { baseId } = useTabs();
  return (
    <MuiTab
      {...injected}
      value={value}
      label={children}
      id={`${baseId}-tab-${slug(value)}`}
      aria-controls={`${baseId}-panel-${slug(value)}`}
    />
  );
}

export function TabPanel({ value, children, className, sx }: { value: string; children: ReactNode; className?: string } & Sx) {
  const ctx = useTabs();
  if (ctx.value !== value) return null;
  return (
    <Box
      role="tabpanel"
      id={`${ctx.baseId}-panel-${slug(value)}`}
      aria-labelledby={`${ctx.baseId}-tab-${slug(value)}`}
      tabIndex={0}
      className={className}
      sx={[{ borderRadius: "4px", "&:focus-visible": { outline: (t) => `2px solid ${t.palette.primary.main}`, outlineOffset: 2 } }, ...list(sx)]}
    >
      {children}
    </Box>
  );
}

/**
 * Link-based tabs for sections that are their own routes: links in a nav (not a
 * tablist), drawn like Material tabs, the current one with `aria-current="page"`.
 */
export function LinkTabs({
  items,
  current,
  label,
}: {
  items: { href: string; label: string; key: string }[];
  current: string;
  label: string;
}) {
  return (
    <Box component="nav" aria-label={label} sx={{ mb: 2.5, display: "flex", overflowX: "auto", borderBottom: 1, borderColor: "divider" }}>
      {items.map((it) => {
        const active = current === it.key;
        return (
          <Box
            component={NextLink}
            key={it.key}
            href={it.href}
            aria-current={active ? "page" : undefined}
            sx={{
              position: "relative",
              px: 2,
              minHeight: 44,
              display: "inline-flex",
              alignItems: "center",
              whiteSpace: "nowrap",
              typography: "body2",
              fontWeight: 500,
              textDecoration: "none",
              color: active ? "primary.main" : "text.secondary",
              "&:hover": { color: active ? "primary.main" : "text.primary", bgcolor: "action.hover" },
              "&::after": active
                ? { content: '""', position: "absolute", left: 0, right: 0, bottom: 0, height: 2, bgcolor: "primary.main" }
                : undefined,
            }}
          >
            {it.label}
          </Box>
        );
      })}
    </Box>
  );
}
