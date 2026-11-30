"use client";

import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEventHandler,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import Box from "@mui/material/Box";
import FormHelperText from "@mui/material/FormHelperText";
import FormLabel from "@mui/material/FormLabel";
import InputAdornment from "@mui/material/InputAdornment";
import MuiIconButton from "@mui/material/IconButton";
import NativeSelect from "@mui/material/NativeSelect";
import OutlinedInput from "@mui/material/OutlinedInput";
import type { SxProps, Theme } from "@mui/material/styles";
import CheckBoxOutlineBlankRounded from "@mui/icons-material/CheckBoxOutlineBlankRounded";
import CheckBoxRounded from "@mui/icons-material/CheckBoxRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";
import SearchRounded from "@mui/icons-material/SearchRounded";
import { isValidDay } from "@/lib/time";
import { DayText } from "./data";
import { ErrorNotice } from "./feedback";

/**
 * Tailwind look of a text control, for the few hand-built controls not yet on MUI
 * (the shell's patient search until it moves). Delete with its last caller.
 */
export const controlClass =
  "w-full rounded-md border bg-surface px-3 text-ink placeholder:text-ink-3 " +
  "border-control hover:border-ink-3 focus:border-scrub focus:outline-none focus:ring-1 focus:ring-scrub " +
  "disabled:bg-paper disabled:text-ink-3 disabled:border-rule-strong " +
  "aria-[invalid=true]:border-alert aria-[invalid=true]:focus:border-alert aria-[invalid=true]:focus:ring-alert";

type Sx = { sx?: SxProps<Theme> };

/**
 * The native attributes (name, value, onChange from react-hook-form's `register`, aria
 * wiring from `fieldAria`, ...) go onto the real <input>/<textarea>, and the ref is the
 * real element, so `register()` and focus-on-error work as before. The root gets only
 * what drives Material's look: disabled, read-only, invalid (`aria-invalid` → error).
 */
function split<T extends { disabled?: boolean; readOnly?: boolean; "aria-invalid"?: unknown }>(props: T) {
  const invalid = props["aria-invalid"] === true || props["aria-invalid"] === "true";
  return { disabled: props.disabled, readOnly: props.readOnly, error: invalid };
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & Sx>(function Input(
  { className, style, sx, ...rest },
  ref,
) {
  return (
    <OutlinedInput
      fullWidth
      inputRef={ref}
      className={className}
      style={style}
      sx={sx}
      {...split(rest)}
      slotProps={{ input: rest }}
    />
  );
});

/**
 * A date the person types or picks. The browser draws the box in its own locale's
 * order (03/04/2026 can mean either), so the chosen day is repeated underneath in
 * words, the way the app shows dates everywhere else ("Friday, 3 April 2026").
 * Use it inside a `Field` like `Input`: it takes `register(...)` or `value`/`onChange`,
 * and `min`/`max`. The echo line is always reserved (16px plus 4px, 20px), so the
 * layout doesn't jump when a date is chosen; in a bottom-aligned toolbar give the
 * items beside it `pb-5`. `echo={false}` where the page already says the day in words.
 */
export const DateInput = forwardRef<
  HTMLInputElement,
  Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { echo?: boolean } & Sx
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
        <Box
          component="p"
          sx={{ mt: 0.5, mb: 0, height: 16, typography: "caption", lineHeight: "16px", color: "text.secondary", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
        >
          {isValidDay(day) ? <DayText day={day} long /> : null}
        </Box>
      )}
    </>
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & Sx>(
  function Textarea({ className, style, sx, rows = 3, ...rest }, ref) {
    return (
      <OutlinedInput
        fullWidth
        multiline
        rows={rows}
        inputRef={ref}
        className={className}
        style={style}
        sx={[{ py: 1, lineHeight: 1.6, "& textarea": { resize: "vertical" } }, ...(Array.isArray(sx) ? sx : [sx])]}
        {...split(rest)}
        // The textarea's own attributes; MUI types its input slot as an <input>.
        slotProps={{ input: rest as unknown as InputHTMLAttributes<HTMLInputElement> }}
      />
    );
  },
);

/** A native select (keyboard and screen-reader behaviour of the platform, works with `register`). */
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & Sx>(function Select(
  { className, style, sx, children, ...rest },
  ref,
) {
  return (
    <NativeSelect
      fullWidth
      className={className}
      style={style}
      sx={sx}
      input={<OutlinedInput {...split(rest)} />}
      inputRef={ref}
      inputProps={rest as SelectHTMLAttributes<HTMLSelectElement> as Record<string, unknown>}
    >
      {children}
    </NativeSelect>
  );
});

/**
 * A Material checkbox drawn over a real, transparent <input type="checkbox">. The icon
 * follows the element's own `:checked` state in CSS, so react-hook-form can write the
 * element directly (defaults, reset()) and the box still shows the truth.
 */
export const Checkbox = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; hint?: ReactNode } & Sx
>(function Checkbox({ label, hint, className, style, sx, id, ...rest }, ref) {
  const auto = useId();
  const cid = id ?? auto;
  return (
    <Box
      className={className}
      style={style}
      sx={[{ display: "flex", alignItems: "flex-start", gap: 0.5 }, ...(Array.isArray(sx) ? sx : [sx])]}
    >
      <Box
        component="span"
        sx={{
          position: "relative",
          display: "inline-flex",
          flexShrink: 0,
          width: 36,
          height: 36,
          m: "-8px 0 -8px -8px",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: "50%",
          color: "text.secondary",
          "&:hover": { bgcolor: "action.hover" },
          "& .on": { display: "none", color: "primary.main" },
          "& input:checked ~ .on": { display: "block" },
          "& input:checked ~ .off": { display: "none" },
          "& input:focus-visible ~ svg": { outline: (t) => `2px solid ${t.palette.primary.main}`, outlineOffset: 1, borderRadius: "4px" },
          "& input:disabled ~ svg": { opacity: 0.38 },
          "&:has(input:disabled)": { bgcolor: "transparent" },
        }}
      >
        <input
          ref={ref}
          id={cid}
          type="checkbox"
          style={{ position: "absolute", inset: 0, margin: 0, opacity: 0, cursor: rest.disabled ? "not-allowed" : "pointer" }}
          {...rest}
        />
        <CheckBoxOutlineBlankRounded className="off" sx={{ fontSize: 22 }} aria-hidden />
        <CheckBoxRounded className="on" sx={{ fontSize: 22 }} aria-hidden />
      </Box>
      <Box component="label" htmlFor={cid} sx={{ typography: "body2", lineHeight: "20px", pt: "2px", cursor: "pointer" }}>
        <Box component="span" sx={{ color: "text.primary" }}>
          {label}
        </Box>
        {hint && (
          <Box component="span" sx={{ display: "block", typography: "caption", color: "text.muted" }}>
            {hint}
          </Box>
        )}
      </Box>
    </Box>
  );
});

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
  sx,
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
  sx?: SxProps<Theme>;
  children: ReactNode;
}) {
  return (
    <Box className={className} sx={[{ minWidth: 0 }, ...(Array.isArray(sx) ? sx : [sx])]}>
      <FormLabel
        htmlFor={htmlFor}
        className={hideLabel ? "sr-only" : undefined}
        sx={
          hideLabel
            ? visuallyHidden
            : { mb: 0.75, display: "flex", alignItems: "baseline", gap: 0.75, color: "text.primary", "&.Mui-focused": { color: "text.primary" } }
        }
      >
        {label}
        {required && <Box component="span" sx={visuallyHidden}> (required)</Box>}
        {optional && (
          <Box component="span" sx={{ typography: "caption", fontWeight: 400, color: "text.muted" }}>
            {" "}
            (optional)
          </Box>
        )}
      </FormLabel>
      {children}
      {error && (
        <FormHelperText id={`${htmlFor}-error`} error sx={{ mt: 0.5, fontSize: "0.875rem", color: "error.main" }}>
          {error}
        </FormHelperText>
      )}
      {hint && (
        <FormHelperText id={`${htmlFor}-hint`} sx={{ mt: 0.5 }}>
          {hint}
        </FormHelperText>
      )}
    </Box>
  );
}

const visuallyHidden = {
  position: "absolute",
  width: 1,
  height: 1,
  p: 0,
  m: "-1px",
  overflow: "hidden",
  clip: "rect(0, 0, 0, 0)",
  whiteSpace: "nowrap",
  border: 0,
} as const;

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
  sx,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  label: string;
  className?: string;
  autoFocus?: boolean;
  sx?: SxProps<Theme>;
}) {
  const change: ChangeEventHandler<HTMLInputElement> = (e) => onChange(e.target.value);
  return (
    <OutlinedInput
      fullWidth
      className={className}
      sx={[{ "& input::-webkit-search-cancel-button": { display: "none" } }, ...(Array.isArray(sx) ? sx : [sx])]}
      type="search"
      value={value}
      onChange={change as ChangeEventHandler<HTMLInputElement | HTMLTextAreaElement>}
      placeholder={placeholder}
      autoFocus={autoFocus}
      slotProps={{ input: { "aria-label": label, maxLength: 100 } }}
      startAdornment={
        <InputAdornment position="start">
          <SearchRounded fontSize="small" sx={{ color: "text.muted" }} aria-hidden />
        </InputAdornment>
      }
      endAdornment={
        value ? (
          <InputAdornment position="end">
            <MuiIconButton edge="end" size="small" onClick={() => onChange("")} aria-label="Clear search">
              <CloseRounded fontSize="small" />
            </MuiIconButton>
          </InputAdornment>
        ) : null
      }
    />
  );
}

export function FormActions({ children, className, sx }: { children: ReactNode; className?: string; sx?: SxProps<Theme> }) {
  return (
    <Box
      className={className}
      sx={[{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: 1, pt: 1 }, ...(Array.isArray(sx) ? sx : [sx])]}
    >
      {children}
    </Box>
  );
}
