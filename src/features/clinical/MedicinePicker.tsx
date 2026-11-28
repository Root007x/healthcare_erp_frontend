"use client";

import { useRef, useState } from "react";
import type { Medicine } from "@/api/types";
import { Button, Combobox } from "@/components/ui";
import { useDebounced } from "@/lib/hooks";
import { medicineLabel } from "@/lib/medicine";
import { useMedicineSearch } from "./api";

/**
 * Search-and-choose over `GET /medicines?search=` (active medicines only, guide 3.8).
 * Built on the shared Combobox: nothing can be chosen from results that don't answer the
 * text in the box, so a fast "amox" then "amlo" then Enter can never pick Amoxicillin.
 * Once chosen, the medicine is shown in full (strength included) with a Change button.
 */
export function MedicinePicker({
  id,
  n,
  chosen,
  error,
  onChoose,
  onClear,
  onBlur,
  fieldRef,
}: {
  id: string;
  /** Which medicine on the prescription (1-based), for accessible names. */
  n: number;
  /** The chosen medicine's label and generic name, or null while searching. */
  chosen: { label: string; generic?: string | null } | null;
  error?: string;
  onChoose: (m: Medicine) => void;
  onClear: () => void;
  onBlur: () => void;
  /** react-hook-form's field ref, so a failed submit can focus this field. */
  fieldRef: (el: HTMLElement | null) => void;
}) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const q = query.trim();
  const debounced = useDebounced(q, 250);
  const search = useMedicineSearch(debounced);
  const settled = debounced === q && !search.isPlaceholderData && !search.isFetching && !!search.data;
  const errorId = `${id}-error`;

  const errorLine = error && (
    <p id={errorId} className="mt-1 text-sm text-alert">
      {error}
    </p>
  );

  if (chosen) {
    return (
      <div>
        <p className="mb-1.5 text-sm font-semibold text-ink" aria-hidden>
          Medicine
        </p>
        <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md border border-control bg-paper py-1.5 pl-3 pr-1">
          {/* Never truncated: the strength is part of what was chosen. */}
          <p id={id} className="min-w-0 break-words">
            <span className="sr-only">Medicine {n}: </span>
            <span className="font-semibold">{chosen.label || "Chosen medicine"}</span>
            {chosen.generic && <span className="ml-2 text-sm text-ink-2">{chosen.generic}</span>}
          </p>
          <Button
            ref={fieldRef}
            size="sm"
            variant="ghost"
            onClick={() => {
              onClear();
              setQuery("");
              setTimeout(() => inputRef.current?.focus(), 0);
            }}
          >
            Change medicine<span className="sr-only"> {n}</span>
          </Button>
        </div>
        {errorLine}
      </div>
    );
  }

  return (
    <div>
      <Combobox<Medicine>
        id={id}
        label="Medicine"
        value={query}
        onValueChange={setQuery}
        items={search.data ?? []}
        getKey={(m) => m.id}
        settled={settled}
        loading={search.isFetching}
        error={search.error}
        onRetry={() => void search.refetch()}
        placeholder="Search by name or generic name"
        emptyText={<>No active medicine matches &ldquo;{q}&rdquo;.</>}
        countText={(count) => (count === 1 ? "1 medicine found" : `${count} medicines found`)}
        onChoose={(m) => {
          setQuery("");
          onChoose(m);
        }}
        renderItem={(m) => (
          <span className="block text-sm">
            <span className="font-semibold">{medicineLabel(m)}</span>
            {m.generic_name && <span className="block text-xs text-ink-2">{m.generic_name}</span>}
          </span>
        )}
        inputRef={(el) => {
          inputRef.current = el;
          fieldRef(el);
        }}
        inputProps={{
          maxLength: 100,
          onBlur,
          "aria-invalid": error ? true : undefined,
          "aria-describedby": error ? errorId : undefined,
        }}
      />
      {errorLine}
    </div>
  );
}
