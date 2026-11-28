"use client";

import {
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import { Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { ErrorNotice, Spinner } from "./feedback";
import { controlClass } from "./form";

export interface ComboboxProps<T> {
  /** The search text. The caller owns it, debounces it and runs the query. */
  value: string;
  onValueChange: (value: string) => void;
  /** Results for the settled query. Ignored (not shown, not choosable) while unsettled. */
  items: readonly T[];
  getKey: (item: T) => string;
  /** One option's content. Show enough to tell similar items apart (PatientIdentity). */
  renderItem: (item: T, state: { active: boolean }) => ReactNode;
  onChoose: (item: T) => void;
  /**
   * True only when `items` answer the text now in the box: the debounced query equals
   * `value`, and the results are neither placeholder data nor refetching. While false,
   * a "Searching…" row replaces the list and neither Enter nor a click can choose, so a
   * fast typist can never pick a result of the previous query.
   */
  settled: boolean;
  /** A request is in flight (spinner in the box). */
  loading?: boolean;
  /** The search failed: the server's sentence and reference replace the list. */
  error?: unknown;
  onRetry?: () => void;
  /** The list opens from this many characters (default 1). */
  minChars?: number;
  /** Visible label text. Pass `hideLabel` when a heading already names the box. */
  label: string;
  hideLabel?: boolean;
  id?: string;
  placeholder?: string;
  hint?: ReactNode;
  autoFocus?: boolean;
  disabled?: boolean;
  /** "No patient matches “amin”." Shown when settled with no results. */
  emptyText?: ReactNode;
  /** The polite announcement once settled, e.g. (n) => `${n} patients found`. */
  countText?: (count: number) => string;
  /** Highlight the first result when results settle, so Enter takes it. Default false. */
  autoHighlight?: boolean;
  /** Enter with exactly one settled result chooses it. Default true. */
  chooseOnlyResultOnEnter?: boolean;
  /** Under the options while settled: "12 more. Narrow the search", a Register link. */
  footer?: ReactNode;
  /** The input element, for react-hook-form's field ref or focus management. */
  inputRef?: Ref<HTMLInputElement>;
  /** Extra attributes for the input (aria-invalid, aria-describedby, onBlur, maxLength). */
  inputProps?: Omit<
    InputHTMLAttributes<HTMLInputElement>,
    "value" | "onChange" | "role" | "id" | "placeholder" | "autoFocus" | "disabled"
  >;
  className?: string;
}

/**
 * An accessible search-and-choose box (WAI-ARIA combobox with a listbox popup, list
 * autocomplete): Down/Up move through results, Enter chooses, Escape closes the list,
 * Home/End jump. The results list sits in the page flow under the input, so it is never
 * clipped by a dialog's scroll area.
 *
 * Safety: nothing can be chosen from results that don't answer the current text (see
 * `settled`). Choosing is the caller's to show: render the chosen item in place of the
 * box, with a "Change" button that brings it back.
 */
export function Combobox<T>({
  value,
  onValueChange,
  items,
  getKey,
  renderItem,
  onChoose,
  settled,
  loading,
  error,
  onRetry,
  minChars = 1,
  label,
  hideLabel,
  id,
  placeholder,
  hint,
  autoFocus,
  disabled,
  emptyText = "No matches.",
  countText = (n) => (n === 1 ? "1 result" : `${n} results`),
  autoHighlight = false,
  chooseOnlyResultOnEnter = true,
  footer,
  inputRef,
  inputProps,
  className,
}: ComboboxProps<T>) {
  const autoId = useId();
  const inputId = id ?? `combobox-${autoId}`;
  const listId = `${inputId}-list`;
  const hintId = `${inputId}-hint`;
  const [open, setOpen] = useState(false);
  // The highlighted option is tracked by key, so a new result set never inherits a
  // highlight by position.
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const enough = value.trim().length >= minChars;
  const expanded = open && enough;
  const shown = settled && !error ? items : [];
  const keyed = shown.map((item) => ({ item, key: getKey(item) }));
  let activeIndex = keyed.findIndex((k) => k.key === activeKey);
  if (activeIndex === -1 && autoHighlight && keyed.length > 0) activeIndex = 0;
  const active = activeIndex >= 0 ? keyed[activeIndex] : null;
  const optionId = (i: number) => `${listId}-${i}`;

  const choose = (item: T) => {
    if (!settled) return;
    onChoose(item);
    setOpen(false);
    setActiveKey(null);
  };

  const move = (to: number) => {
    if (keyed.length === 0) return;
    const i = Math.max(0, Math.min(keyed.length - 1, to));
    setActiveKey(keyed[i].key);
    document.getElementById(optionId(i))?.scrollIntoView({ block: "nearest" });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    inputProps?.onKeyDown?.(e);
    if (e.defaultPrevented) return;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        if (!expanded) setOpen(true);
        else move(activeIndex + 1);
        break;
      case "ArrowUp":
        e.preventDefault();
        if (expanded) move(activeIndex <= 0 ? 0 : activeIndex - 1);
        break;
      case "Home":
        if (expanded && keyed.length > 0 && activeIndex >= 0) {
          e.preventDefault();
          move(0);
        }
        break;
      case "End":
        if (expanded && keyed.length > 0 && activeIndex >= 0) {
          e.preventDefault();
          move(keyed.length - 1);
        }
        break;
      case "Enter":
        // Never submit the surrounding form from the search box.
        e.preventDefault();
        if (!expanded || !settled || e.nativeEvent.isComposing) break;
        if (active) choose(active.item);
        else if (chooseOnlyResultOnEnter && keyed.length === 1) choose(keyed[0].item);
        break;
      case "Escape":
        if (expanded) {
          e.preventDefault();
          setOpen(false);
          setActiveKey(null);
        }
        break;
    }
  };

  const announce = !expanded || error ? "" : !settled ? "" : keyed.length === 0 ? "No results" : countText(keyed.length);

  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={inputId} className={cn(hideLabel ? "sr-only" : "mb-1.5 block text-sm font-semibold text-ink")}>
        {label}
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
        <input
          {...inputProps}
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={expanded && active ? optionId(activeIndex) : undefined}
          aria-describedby={[inputProps?.["aria-describedby"], hint ? hintId : null].filter(Boolean).join(" ") || undefined}
          aria-busy={loading || undefined}
          autoComplete="off"
          spellCheck={false}
          value={value}
          placeholder={placeholder}
          autoFocus={autoFocus}
          disabled={disabled}
          onChange={(e) => {
            onValueChange(e.target.value);
            setActiveKey(null);
            setOpen(true);
          }}
          onFocus={(e) => {
            if (blurTimer.current) clearTimeout(blurTimer.current);
            setOpen(true);
            inputProps?.onFocus?.(e);
          }}
          onBlur={(e) => {
            // Let a click on an option land before the list closes.
            blurTimer.current = setTimeout(() => setOpen(false), 120);
            inputProps?.onBlur?.(e);
          }}
          onKeyDown={onKeyDown}
          className={cn(controlClass, "h-10 pl-9 pr-9 text-[0.95rem]", inputProps?.className)}
        />
        {loading && <Spinner className="absolute right-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />}
      </div>
      {hint && (
        <p id={hintId} className="mt-1 text-xs text-ink-3">
          {hint}
        </p>
      )}

      <div role="status" aria-live="polite" className="sr-only">
        {announce}
      </div>

      {/* The listbox is always in the DOM so aria-controls resolves; it holds options only when settled. */}
      <div
        className={cn(
          "mt-1 overflow-hidden rounded-md border border-rule bg-surface shadow-pop",
          !expanded && "hidden",
        )}
        onMouseDown={(e) => e.preventDefault()}
      >
        {expanded && error ? (
          <div className="p-2">
            <ErrorNotice error={error} onRetry={onRetry} compact />
          </div>
        ) : expanded && !settled ? (
          <p className="flex items-center gap-2 px-3 py-2 text-sm text-ink-3">
            <Spinner className="size-4" /> Searching…
          </p>
        ) : expanded && keyed.length === 0 ? (
          <div className="px-3 py-2 text-sm text-ink-2">{emptyText}</div>
        ) : null}
        <ul id={listId} role="listbox" aria-label={label} className="max-h-72 overflow-y-auto">
          {keyed.map(({ item, key }, i) => {
            const isActive = i === activeIndex;
            return (
              <li
                key={key}
                id={optionId(i)}
                role="option"
                aria-selected={isActive}
                onMouseEnter={() => setActiveKey(key)}
                onClick={() => choose(item)}
                className={cn(
                  "cursor-pointer border-b border-rule px-3 py-2 last:border-b-0",
                  isActive && "bg-scrub-soft shadow-[inset_3px_0_0_var(--color-scrub)]",
                )}
              >
                {renderItem(item, { active: isActive })}
              </li>
            );
          })}
        </ul>
        {expanded && settled && !error && footer && (
          <div className="border-t border-rule px-3 py-2 text-xs text-ink-2">{footer}</div>
        )}
      </div>
    </div>
  );
}
