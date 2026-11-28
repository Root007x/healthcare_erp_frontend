"use client";

import { useState } from "react";
import type { PatientRef } from "@/api/types";
import { Can, useAuth } from "@/auth/AuthProvider";
import { Button, ButtonLink, ErrorNotice, Ident, Notice, SearchInput, Spinner } from "@/components/ui";
import { useDebounced } from "@/lib/hooks";
import { sexLabel } from "@/lib/labels";
import { usePatientLookup } from "./api";

/** Choose the patient: search by name, number, phone or national ID. */
export function PatientPicker({
  value,
  onChange,
  locked,
}: {
  value: PatientRef | null;
  onChange: (p: PatientRef | null) => void;
  /** Shown but not changeable (reschedule). */
  locked?: boolean;
}) {
  const { can } = useAuth();
  const [draft, setDraft] = useState("");
  const search = useDebounced(draft.trim(), 300);
  const { data, error, isFetching, refetch } = usePatientLookup(search);

  if (value) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-rule bg-paper px-3 py-2.5">
        <div className="min-w-0">
          <p className="font-semibold">{value.full_name}</p>
          <Ident className="text-sm text-ink-2">{value.patient_number}</Ident>
        </div>
        {!locked && (
          <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
            Change patient
          </Button>
        )}
      </div>
    );
  }

  if (!can("patients:read")) {
    return (
      <Notice tone="caution">Finding patients needs the permission patients:read. Ask an administrator.</Notice>
    );
  }

  return (
    <div>
      <SearchInput
        label="Search patients"
        value={draft}
        onChange={setDraft}
        placeholder="Name, P-000123, phone or national ID"
        autoFocus
      />
      <div className="mt-2" aria-live="polite">
        {error ? (
          <ErrorNotice error={error} onRetry={() => refetch()} compact />
        ) : !search ? (
          <p className="text-sm text-ink-3">Type to search. Patients must be registered before booking.</p>
        ) : !data ? (
          <p className="flex items-center gap-2 text-sm text-ink-3">
            <Spinner className="size-4" /> Searching
          </p>
        ) : data.items.length === 0 ? (
          <div className="flex flex-wrap items-center gap-3 text-sm text-ink-2">
            <span>No patient matches “{search}”.</span>
            <Can perm="patients:manage">
              <ButtonLink href="/patients/new" size="sm">
                Register patient
              </ButtonLink>
            </Can>
          </div>
        ) : (
          <ul className={`divide-y divide-rule rounded-md border border-rule bg-surface ${isFetching ? "opacity-70" : ""}`}>
            {data.items.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => onChange({ id: p.id, patient_number: p.patient_number, full_name: p.full_name })}
                  className="flex w-full flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-3 py-2 text-left hover:bg-paper"
                >
                  <span className="min-w-0">
                    <span className="font-semibold">{p.full_name}</span>{" "}
                    <span className="ident text-sm text-ink-2">{p.patient_number}</span>
                  </span>
                  <span className="tabular text-sm text-ink-3">
                    {[sexLabel[p.sex], p.age != null ? `${p.age} years` : null, p.phone].filter(Boolean).join(", ")}
                  </span>
                </button>
              </li>
            ))}
            {data.total > data.items.length && (
              <li className="px-3 py-2 text-xs text-ink-3">
                {data.total - data.items.length} more. Narrow the search to find them.
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
