"use client";

import { useState } from "react";
import type { PatientRef } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { ErrorNotice, Ident, LoadingBlock, Notice, SearchInput } from "@/components/ui";
import { useDebounced } from "@/lib/hooks";
import { useBillingPatientSearch } from "./api";

/**
 * The billing desk's patient finder. To be replaced by the shared patient picker from
 * features/patients (audit B11, D21) once that lands.
 */
export function BillingPatientPicker({
  onPick,
  autoFocus,
  label = "Find a patient",
}: {
  onPick: (p: PatientRef) => void;
  autoFocus?: boolean;
  label?: string;
}) {
  const { can } = useAuth();
  const [draft, setDraft] = useState("");
  const search = useDebounced(draft.trim(), 300);
  const { data, error, isFetching, refetch } = useBillingPatientSearch(search);

  if (!can("patients:read")) {
    return (
      <Notice tone="info" title="You can't search patients">
        Finding a patient needs the permission patients:read. Open an invoice from the list instead, or ask an
        administrator.
      </Notice>
    );
  }

  const count = search && data && !isFetching ? data.total : null;

  return (
    <div className="max-w-xl">
      <SearchInput
        label={label}
        value={draft}
        onChange={setDraft}
        placeholder="Name, P-000123, phone or national ID"
        autoFocus={autoFocus}
      />
      <p role="status" className="sr-only">
        {count === null ? "" : count === 1 ? "1 patient found" : `${count} patients found`}
      </p>
      {search && (
        <div className="mt-2">
          {error ? (
            <ErrorNotice error={error} onRetry={() => refetch()} compact />
          ) : !data ? (
            <LoadingBlock label="Finding patients" className="py-4" />
          ) : data.items.length === 0 ? (
            <p className="py-3 text-sm text-ink-2">No patient matches “{search}”. Check the spelling or try the phone number.</p>
          ) : (
            <ul className={isFetching ? "opacity-70" : undefined} aria-label="Matching patients">
              {data.items.map((p) => (
                <li key={p.id} className="border-b border-rule last:border-b-0">
                  <button
                    type="button"
                    onClick={() => onPick({ id: p.id, full_name: p.full_name, patient_number: p.patient_number })}
                    className="flex w-full flex-wrap items-baseline gap-x-3 gap-y-0.5 rounded px-2 py-2 text-left hover:bg-paper-2"
                  >
                    <Ident className="text-ink-2">{p.patient_number}</Ident>
                    <span className="font-semibold">{p.full_name}</span>
                    <span className="text-sm text-ink-3 tabular">
                      {[p.age !== null ? `${p.age} years` : null, p.phone].filter(Boolean).join(" · ")}
                    </span>
                  </button>
                </li>
              ))}
              {data.total > data.items.length && (
                <li className="px-2 pt-2 text-xs text-ink-3">
                  Showing {data.items.length} of {data.total}. Type more of the name or the patient number.
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
