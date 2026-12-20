"use client";

import { forwardRef } from "react";
import { isApiError } from "@/api/client";
import type { SafetyWarning } from "@/api/types";
import Box from "@mui/material/Box";
import { Notice } from "./feedback";
import { Field, Textarea, fieldAria } from "./form";

/** Guide 8: an override reason is 3 to 500 characters, trimmed. */
export const OVERRIDE_MIN = 3;
export const OVERRIDE_MAX = 500;

/**
 * The safety warnings in a `409` from prescribing, a counter sale or a ward medicine
 * order (`body.warnings`): a medicine matches an active allergy, or the same drug is
 * there twice. Null for any other error, including a 409 without warnings (stock).
 */
export function safetyWarningsOf(err: unknown): SafetyWarning[] | null {
  if (!isApiError(err) || err.status !== 409) return null;
  const w = err.body.warnings;
  return Array.isArray(w) && w.length > 0 ? (w as SafetyWarning[]) : null;
}

/** Why an override reason can't be sent yet, or null when it can. */
export function overrideReasonProblem(reason: string): string | null {
  const n = reason.trim().length;
  if (n < OVERRIDE_MIN) return `Give the reason to go ahead (at least ${OVERRIDE_MIN} characters).`;
  if (n > OVERRIDE_MAX) return `Keep the reason to ${OVERRIDE_MAX} characters.`;
  return null;
}

/**
 * The warnings as the server wrote them, and the reason to go ahead anyway. Nothing was
 * saved: the person reads the warnings, then either changes the medicines or gives a
 * reason, which is kept with the record (with the warnings it overrode).
 */
export const SafetyOverride = forwardRef<
  HTMLTextAreaElement,
  {
    warnings: SafetyWarning[];
    reason: string;
    onReasonChange: (v: string) => void;
    error?: string | null;
    /** What going ahead means here, e.g. "prescribe" or "sell". */
    verb: string;
    id?: string;
  }
>(function SafetyOverride({ warnings, reason, onReasonChange, error, verb, id = "safety-override" }, ref) {
  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 1.5 } }}>
      <Notice tone="alert" live="assertive" title="Check these safety warnings">
        <Box component="ul" sx={{ pl: 2.5, listStyle: "disc", "& > :not(:last-child)": { mb: 0.5 } }}>
          {warnings.map((w, i) => (
            <li key={i}>
              <Box component="span" sx={{ fontWeight: 500 }}>
                {w.kind === "allergy" ? "Allergy: " : "Same drug twice: "}
              </Box>
              {w.message}
            </li>
          ))}
        </Box>
        <Box component="p" sx={{ mt: 1 }}>
          Nothing was saved. Change the medicines, or give the reason to {verb} anyway: it is kept with the
          record, with these warnings.
        </Box>
      </Notice>
      <Field label={`Reason to ${verb} anyway`} htmlFor={id} error={error ?? undefined} required>
        <Textarea
          ref={ref}
          {...fieldAria(id, error ?? undefined)}
          rows={2}
          maxLength={OVERRIDE_MAX}
          value={reason}
          onChange={(e) => onReasonChange(e.target.value)}
        />
      </Field>
    </Box>
  );
});

/** On a saved record: the warnings someone went ahead despite, and why. */
export function OverriddenWarnings({
  reason,
  warnings,
  who = "Prescribed",
}: {
  reason: string | null;
  warnings: SafetyWarning[] | null;
  who?: string;
}) {
  if (!reason && !warnings?.length) return null;
  return (
    <Notice tone="caution" title={`${who} despite safety warnings`}>
      {warnings?.length ? (
        <Box component="ul" sx={{ pl: 2.5, listStyle: "disc" }}>
          {warnings.map((w, i) => (
            <li key={i}>{w.message}</li>
          ))}
        </Box>
      ) : null}
      {reason && (
        <Box component="p" sx={{ mt: 0.5 }}>
          Reason: {reason}
        </Box>
      )}
    </Notice>
  );
}
