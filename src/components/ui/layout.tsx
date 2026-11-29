"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Tabs as T } from "radix-ui";
import { cn } from "@/lib/cn";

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
    <header className="mb-6">
      {back && (
        <Link href={back.href} className="mb-2 inline-flex items-center gap-1 text-sm text-ink-2 hover:text-ink">
          <ArrowLeft className="size-3.5" aria-hidden /> {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-[-0.01em] text-ink">{title}</h1>
          {description && <p className="mt-1 max-w-[70ch] text-ink-2">{description}</p>}
          {meta && <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-2">{meta}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

/** A titled group on a page. Panels only when the grouping is real. */
export function Section({
  title,
  description,
  actions,
  children,
  className,
  panel = true,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  panel?: boolean;
}) {
  return (
    <section className={cn("min-w-0", panel && "rounded-lg border border-rule bg-surface px-4 py-4 sm:px-5", className)}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            {title && <h2 className="text-lg font-semibold text-ink">{title}</h2>}
            {description && <p className="mt-0.5 text-sm text-ink-2">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** Space kept clear of the sticky header when lifting a field into view (h-14 plus a gap). */
const HEADER_CLEARANCE = 72;

/**
 * The save bar that stays at the bottom of a long form (the consultation editor). A
 * field reached with Tab never ends up behind it (WCAG 2.4.11/2.4.12): while the bar is
 * on screen it sets the page's scroll-padding-bottom to its height, and because Chrome
 * scrolls a text field only far enough to show its caret, it also lifts any focused
 * field the bar overlaps fully into view. Keep it to one row: put errors above it, not
 * inside. `status` is announced politely when it changes.
 *
 * Inside a padded Section, pull it to the panel's edges: className="-mx-4 sm:-mx-5".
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
}: {
  status?: ReactNode;
  context?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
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
      if (!(t instanceof HTMLElement) || el.contains(t) || t.closest("[role=dialog],[role=alertdialog],[data-radix-popper-content-wrapper]")) {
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
    <div
      ref={ref}
      className={cn(
        "sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-rule bg-surface px-4 py-3 sm:px-5",
        className,
      )}
    >
      {context && <div className="w-full min-w-0 text-sm">{context}</div>}
      <div className="min-w-0 text-sm" aria-live="polite">
        {status}
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function Toolbar({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("mb-4 flex flex-wrap items-end gap-3", className)}>{children}</div>;
}

export function KeyValues({
  items,
  columns = 2,
  className,
}: {
  items: { label: ReactNode; value: ReactNode; wide?: boolean }[];
  columns?: 1 | 2 | 3;
  className?: string;
}) {
  const cols = { 1: "", 2: "sm:grid-cols-2", 3: "sm:grid-cols-2 lg:grid-cols-3" }[columns];
  return (
    <dl className={cn("grid grid-cols-1 gap-x-8 gap-y-3", cols, className)}>
      {items.map((it, i) => (
        <div key={i} className={cn("min-w-0", it.wide && "sm:col-span-full")}>
          <dt className="text-xs text-ink-3">{it.label}</dt>
          <dd className="mt-0.5 break-words text-ink">
            {it.value === null || it.value === undefined || it.value === "" ? (
              <span className="text-ink-3">Not recorded</span>
            ) : (
              it.value
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export const Tabs = T.Root;

export function TabList({ children, label }: { children: ReactNode; label: string }) {
  return (
    <T.List aria-label={label} className="mb-5 flex gap-1 overflow-x-auto border-b border-rule">
      {children}
    </T.List>
  );
}

export function Tab({ value, children }: { value: string; children: ReactNode }) {
  return (
    <T.Trigger
      value={value}
      className={cn(
        "-mb-px whitespace-nowrap border-b-2 border-transparent px-3 pb-2.5 pt-1 text-sm font-semibold text-ink-2",
        "hover:text-ink data-[state=active]:border-scrub data-[state=active]:text-ink",
      )}
    >
      {children}
    </T.Trigger>
  );
}

export const TabPanel = T.Content;

/** Link-based tabs for sections that are their own routes. */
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
    <nav aria-label={label} className="mb-5 flex gap-1 overflow-x-auto border-b border-rule">
      {items.map((it) => (
        <Link
          key={it.key}
          href={it.href}
          aria-current={current === it.key ? "page" : undefined}
          className={cn(
            "-mb-px whitespace-nowrap border-b-2 px-3 pb-2.5 pt-1 text-sm font-semibold",
            current === it.key ? "border-scrub text-ink" : "border-transparent text-ink-2 hover:text-ink",
          )}
        >
          {it.label}
        </Link>
      ))}
    </nav>
  );
}
