import type { KeyboardEvent } from "react";
import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import { ApiError, isApiError } from "@/api/client";

/**
 * Maps a 422's `loc` paths onto form fields (guide 6.4). Drops the first element
 * ("body"/"query") and joins the rest with dots, which is react-hook-form's path syntax
 * ("items.0.quantity"). Returns the message for the top of the form, if any.
 */
export function applyServerErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  knownFields?: readonly string[],
): string | null {
  if (!isApiError(error)) return "Something went wrong. Try again.";
  if (error.status !== 422 || error.fields.length === 0) return error.detail;

  let top: string | null = null;
  for (const f of error.fields) {
    const path = f.loc.slice(1).join(".");
    const message = f.msg.replace(/^Value error, /, "");
    if (!path || (knownFields && !knownFields.some((k) => path === k || path.startsWith(k + ".")))) {
      top = top ? `${top} ${message}` : message;
      continue;
    }
    setError(path as Path<T>, { type: "server", message });
  }
  return top;
}

/**
 * Maps a failed write onto a form: 422 field errors go to their fields; what's left
 * (a business rule, a 403 sentence, a cross-field rule) is returned for the top of the
 * form. The request reference is kept, so it shows.
 * Pass the result to `<FormError error={...} />`.
 */
export function serverFormError<T extends FieldValues>(
  err: unknown,
  setError: UseFormSetError<T>,
  fields: readonly string[],
): unknown {
  const message = applyServerErrors(err, setError, fields);
  if (isApiError(err) && err.status !== 422) return err;
  if (!message) return null;
  return isApiError(err)
    ? new ApiError({ status: err.status, detail: message, requestId: err.requestId, body: err.body })
    : new Error(message);
}

/**
 * `<form onKeyDown={preventEnterSubmit}>` for forms whose submit is irreversible or
 * creates a permanent record (dispense, prescribe, save a version): Enter in a text
 * input no longer submits. Textareas, buttons and selects keep their own Enter.
 */
export function preventEnterSubmit(e: KeyboardEvent<HTMLElement>) {
  if (e.key === "Enter" && e.target instanceof HTMLInputElement && !e.nativeEvent.isComposing) {
    e.preventDefault();
  }
}

/** Trims strings and turns "" into null, for optional fields. */
export function nullIfBlank(v: string | null | undefined): string | null {
  if (v === undefined || v === null) return null;
  const t = v.trim();
  return t === "" ? null : t;
}

/**
 * Builds a PATCH body from only the changed fields (guide 6.10). `null` clears a field.
 */
export function changedFields<T extends Record<string, unknown>>(
  original: Partial<T>,
  next: T,
): Partial<T> {
  const out: Partial<T> = {};
  for (const key of Object.keys(next) as (keyof T)[]) {
    const a = original[key] ?? null;
    const b = next[key] ?? null;
    if (JSON.stringify(a) !== JSON.stringify(b)) out[key] = next[key];
  }
  return out;
}

export const PHONE_PATIENT = /^\+?[0-9]{5,15}$/;
export const stripPhone = (v: string) => v.replace(/[\s\-.()]/g, "");
export const PHONE_STAFF = /^\+?[0-9 ()-]{3,30}$/;
export const NATIONAL_ID = /^[A-Za-z0-9-]{4,30}$/;
export const ICD10 = /^[A-TV-Z][0-9][0-9AB](\.[0-9A-TV-Z]{1,4})?$/;
export const DEPT_CODE = /^[A-Z][A-Z0-9]{1,9}$/;
export const SERVICE_CODE = /^[A-Z0-9][A-Z0-9-]{1,29}$/;
export const ROLE_NAME = /^[a-z][a-z0-9_]{1,49}$/;
export const MED_REG = /^[A-Za-z0-9/-]{2,50}$/;
export const TIME_HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
