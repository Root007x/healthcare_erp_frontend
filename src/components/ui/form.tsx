"use client";

import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { isValidDay } from "@/lib/time";
import { DayText } from "./data";
import { ErrorNotice } from "./feedback";

/**
 * Control boundary: `border-control` (3:1, WCAG 1.4.11). Focus thickens it to a solid
 * 2px scrub line (border + 1px ring), alert when the value is invalid.
 */
export const controlClass =
  "w-full rounded-md border bg-surface px-3 text-ink placeholder:text-ink-3 " +
  "border-control hover:border-ink-3 focus:border-scrub focus:outline-none focus:ring-1 focus:ring-scrub " +
  "disabled:bg-paper disabled:text-ink-3 disabled:border-rule-strong " +
  "aria-[invalid=true]:border-alert aria-[invalid=true]:focus:border-alert aria-[invalid=true]:focus:ring-alert";
const control = controlClass;

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...rest },
  ref,
) {
  return <input ref={ref} className={cn(control, "h-10 text-base", className)} {...rest} />;
});

/**
 * A date the person types or picks. The browser draws the box in its own locale's
 * order (03/04/2026 can mean either), so the chosen day is repeated underneath in
 * words, the way the app shows dates everywhere else ("Friday, 3 April 2026").
 * Use it inside a `Field` like `Input`: it takes `register(...)` or `value`/`onChange`,
 * and `min`/`max`. The echo line is always reserved (h-4 plus mt-1, 20px), so the
 * layout doesn't jump when a date is chosen; in a bottom-aligned toolbar give the
 * items beside it `pb-5`. `echo={false}` where the page already says the day in words.
 */
export const DateInput = forwardRef<
  HTMLInputElement,
  Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { echo?: boolean }
>(function DateInput({ echo = true, onChange, className, ...rest }, ref) {
  const inner = useRef<HTMLInputElement | null>(null);
  const controlled = rest.value !== undefined;
  const [seen, setSeen] = useState(() => String(rest.value ?? rest.defaultValue ?? ""));
  // react-hook-form writes defaults and reset() values straight into the element,
  // without an event: read the element back after each render to stay in step.
  // No dependency list on purpose; the state only changes when the value differs.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    const v = inner.current?.value ?? "";
    if (!controlled && v !== seen) setSeen(v);
  });
  const day = controlled ? String(rest.value ?? "") : seen;
  return (
    <>
      <Input
        ref={(el) => {
          inner.current = el;
          if (typeof ref === "function") ref(el);
          else if (ref) ref.current = el;
        }}
        type="date"
        className={className}
        onChange={(e) => {
          setSeen(e.target.value);
          onChange?.(e);
        }}
        {...rest}
      />
      {echo && (
        <p className="mt-1 h-4 truncate text-xs leading-4 text-ink-2">
          {isValidDay(day) ? <DayText day={day} long /> : null}
        </p>
      )}
    </>
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, rows = 3, ...rest }, ref) {
    return (
      <textarea ref={ref} rows={rows} className={cn(control, "py-2 text-base leading-relaxed", className)} {...rest} />
    );
  },
);

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { className, children, ...rest },
  ref,
) {
  return (
    <select
      ref={ref}
      className={cn(
        control,
        "select-chevron h-10 appearance-none pr-8 text-base",
        className,
      )}
      {...rest}
    >
      {children}
    </select>
  );
});

export const Checkbox = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; hint?: ReactNode }>(
  function Checkbox({ label, hint, className, id, ...rest }, ref) {
    const auto = useId();
    const cid = id ?? auto;
    return (
      <div className={cn("flex items-start gap-2.5", className)}>
        <input
          ref={ref}
          id={cid}
          type="checkbox"
          className="mt-0.5 size-4 shrink-0 rounded border-control accent-scrub"
          {...rest}
        />
        <label htmlFor={cid} className="text-sm leading-5">
          <span className="text-ink">{label}</span>
          {hint && <span className="block text-xs text-ink-3">{hint}</span>}
        </label>
      </div>
    );
  },
);

/**
 * Label + control + hint + error. Pass the control as children; `id` ties them together.
 * The hint stays visible next to an error (limits matter most then). Field errors are not
 * live regions: on submit, focus moves to the first invalid control, which reads its
 * error through aria-describedby. Spread `fieldAria(id, error, !!hint)` on the control.
 */
export function Field({
  label,
  htmlFor,
  hint,
  error,
  required,
  optional,
  hideLabel,
  className,
  children,
}: {
  label: ReactNode;
  htmlFor: string;
  hint?: ReactNode;
  error?: string;
  required?: boolean;
  optional?: boolean;
  /** The label is still the field's name, but not shown: when a heading right above says the same. */
  hideLabel?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <label
        htmlFor={htmlFor}
        className={hideLabel ? "sr-only" : "mb-1.5 flex items-baseline gap-1.5 text-sm font-semibold text-ink"}
      >
        {label}
        {required && <span className="sr-only"> (required)</span>}
        {optional && <span className="text-xs font-normal text-ink-3"> (optional)</span>}
      </label>
      {children}
      {error && (
        <p id={`${htmlFor}-error`} className="mt-1 text-sm text-alert">
          {error}
        </p>
      )}
      {hint && (
        <p id={`${htmlFor}-hint`} className="mt-1 text-xs text-ink-3">
          {hint}
        </p>
      )}
    </div>
  );
}

/** Spread on a control inside <Field> to wire aria attributes. Pass `hint` when the Field has one. */
export function fieldAria(id: string, error?: string, hint?: boolean) {
  const describedBy = [error ? `${id}-error` : null, hint ? `${id}-hint` : null].filter(Boolean).join(" ");
  return {
    id,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy || undefined,
  } as const;
}

/**
 * The top-of-form error: rules spanning several fields, or a business-rule refusal.
 * `message` is a sentence already in hand (the server's, verbatim); `error` an API
 * failure. Both look the same: ErrorNotice, the alert.
 */
export function FormError({
  error,
  message,
  className,
  children,
}: {
  error?: unknown;
  message?: string | null;
  className?: string;
  children?: ReactNode;
}) {
  const shown = message || error;
  if (!shown) return null;
  return (
    <ErrorNotice error={shown} compact className={className}>
      {children}
    </ErrorNotice>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder,
  label,
  className,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  label: string;
  className?: string;
  autoFocus?: boolean;
}) {
  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
      <input
        type="search"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
        maxLength={100}
        className={cn(control, "h-10 pl-9 pr-9 text-base [&::-webkit-search-cancel-button]:hidden")}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-3 hover:text-ink"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}

export function FormActions({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-wrap items-center justify-end gap-2 pt-2", className)}>{children}</div>;
}
