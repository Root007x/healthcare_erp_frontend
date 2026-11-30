"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import type { Patient } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  Combobox,
  ErrorNotice,
  LoadingBlock,
  Notice,
  PatientIdentity,
  type PatientIdentityFields,
} from "@/components/ui";
import { useDebounced } from "@/lib/hooks";
import { registerHref, usePatient, usePatientSearch } from "./api";
import Box from "@mui/material/Box";
import type { SxProps, Theme } from "@mui/material/styles";

const LIMIT = 8;

/** Enough to say who the patient is: a full `Patient`, or a `PatientRef` (name and number). */
export type PatientPickerValue = PatientIdentityFields & { id: string };

export interface PatientPickerProps {
  /**
   * The chosen patient, or null to show the search. Pass an object when you have one (it
   * is shown as is), or a patient id (from the URL, a filter) and the picker loads it.
   */
  value: PatientPickerValue | string | null;
  /** The full patient when one is chosen from the results; null on "Change patient". */
  onChange: (patient: Patient | null) => void;
  /** The search box's label. Default "Find the patient". */
  label?: string;
  /** Visually hide the label when a heading right above already names the box. */
  hideLabel?: boolean;
  autoFocus?: boolean;
  /** Shown but not changeable (rescheduling keeps the patient). */
  locked?: boolean;
  /**
   * Offer "Register a new patient" (with patients:manage), coming back to this path once
   * registered with `?patient=<new id>` set. Pass the current path and query, including
   * what has been chosen so far, so nothing is lost on the way.
   */
  registerReturnTo?: string;
  /** A field error from the surrounding form (filters). */
  error?: string;
  id?: string;
  className?: string;
  sx?: SxProps<Theme>;
}

const list = (sx?: SxProps<Theme>) => (Array.isArray(sx) ? sx : sx ? [sx] : []);

/**
 * Choose a patient: search by name, patient number, phone or national ID, then the
 * chosen patient's identity (name, number, sex, age, phone) stays on screen with a
 * "Change patient" button. Built on Combobox, so a result of an earlier query can never
 * be chosen, and Enter with exactly one settled result takes it.
 *
 * Needs patients:read to search; without it, a chosen patient passed as an object is
 * still shown.
 */
export function PatientPicker({
  value,
  onChange,
  label = "Find the patient",
  hideLabel,
  autoFocus,
  locked,
  registerReturnTo,
  error,
  id,
  className,
  sx,
}: PatientPickerProps) {
  const { can } = useAuth();
  const canSearch = can("patients:read");
  const autoId = useId();
  const inputId = id ?? `patient-picker-${autoId}`;
  // After a choice, focus moves to the chosen card; after "Change", back to the box.
  const justChose = useRef(false);
  const [reopened, setReopened] = useState(false);

  const byId = usePatient(typeof value === "string" ? value : undefined, { enabled: canSearch });

  const change = () => {
    setReopened(true);
    onChange(null);
  };

  if (value) {
    const shown = typeof value === "string" ? byId.data : value;
    if (!shown) {
      if (typeof value === "string" && byId.error) {
        return (
          <Box className={className} sx={[{ "& > :not(:last-child)": { mb: 1 } }, ...list(sx)]}>
            <ErrorNotice error={byId.error} onRetry={() => byId.refetch()} compact />
            {!locked && (
              <Button size="sm" variant="ghost" onClick={change}>
                Choose another patient
              </Button>
            )}
          </Box>
        );
      }
      if (!canSearch) {
        return (
          <Notice tone="caution" className={className} sx={sx}>
            Showing this patient needs the permission patients:read. Ask an administrator.
          </Notice>
        );
      }
      return <LoadingBlock label="Loading the patient" className={className} sx={[{ py: 2 }, ...list(sx)]} />;
    }
    return (
      <Box
        ref={(el: HTMLDivElement | null) => {
          if (el && justChose.current) {
            justChose.current = false;
            el.focus();
          }
        }}
        role="group"
        aria-label="Chosen patient"
        tabIndex={-1}
        className={className}
        sx={[
          {
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            columnGap: 1.5,
            rowGap: 1,
            borderRadius: "12px",
            border: 1,
            borderColor: "divider",
            bgcolor: "background.default",
            px: 1.5,
            py: 1.25,
          },
          ...list(sx),
        ]}
      >
        <PatientIdentity patient={shown} />
        {!locked && (
          <Button size="sm" variant="ghost" onClick={change}>
            Change patient
          </Button>
        )}
      </Box>
    );
  }

  if (!canSearch) {
    return (
      <Notice tone="caution" className={className} sx={sx}>
        Finding patients needs the permission patients:read. Ask an administrator.
      </Notice>
    );
  }

  return (
    <PatientSearchBox
      inputId={inputId}
      label={label}
      hideLabel={hideLabel}
      autoFocus={autoFocus || reopened}
      error={error}
      registerReturnTo={can("patients:manage") ? registerReturnTo : undefined}
      className={className}
      sx={sx}
      onChoose={(p) => {
        justChose.current = true;
        onChange(p);
      }}
    />
  );
}

function PatientSearchBox({
  inputId,
  label,
  hideLabel,
  autoFocus,
  error,
  registerReturnTo,
  className,
  sx,
  onChoose,
}: {
  inputId: string;
  label: string;
  hideLabel?: boolean;
  autoFocus?: boolean;
  error?: string;
  registerReturnTo?: string;
  className?: string;
  sx?: SxProps<Theme>;
  onChoose: (p: Patient) => void;
}) {
  const [draft, setDraft] = useState("");
  const query = draft.trim();
  const search = useDebounced(query, 250);
  const s = usePatientSearch(search, 0, LIMIT, { enabled: search.length > 0 });
  const settled = search === query && !!s.data && !s.isPlaceholderData && !s.isFetching;
  const items = s.data?.items ?? [];
  const more = (s.data?.total ?? 0) - items.length;
  const errorId = `${inputId}-error`;

  return (
    <Box className={className} sx={sx}>
      <Combobox<Patient>
        id={inputId}
        label={label}
        hideLabel={hideLabel}
        value={draft}
        onValueChange={setDraft}
        items={items}
        getKey={(p) => p.id}
        renderItem={(p) => <PatientIdentity patient={p} size="sm" copy={false} />}
        onChoose={onChoose}
        settled={settled}
        loading={s.isFetching}
        error={s.error}
        onRetry={() => s.refetch()}
        placeholder="Name, P-000123, phone or national ID"
        autoFocus={autoFocus}
        emptyText={<>No patient matches “{query}”. Check the spelling or try the phone number.</>}
        countText={(n) => (n === 1 ? "1 patient found" : `${n} patients found`)}
        footer={more > 0 ? `${more} more. Type more of the name, or the patient number.` : undefined}
        inputProps={{
          maxLength: 100,
          "aria-invalid": error ? true : undefined,
          "aria-describedby": error ? errorId : undefined,
        }}
      />
      {error && (
        <Box
          component="p"
          id={errorId}
          sx={{ mt: 0.5, fontSize: "0.875rem", lineHeight: "1.3rem", color: "error.main" }}
        >
          {error}
        </Box>
      )}
      {registerReturnTo !== undefined && (
        <Box component="p" sx={{ mt: 1, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
          Not registered yet?{" "}
          <Box
            component={Link}
            href={registerHref(registerReturnTo)}
            sx={{ fontWeight: 500, color: "primary.main", "&:hover": { textDecoration: "underline" } }}
          >
            Register a new patient
          </Box>
        </Box>
      )}
    </Box>
  );
}
