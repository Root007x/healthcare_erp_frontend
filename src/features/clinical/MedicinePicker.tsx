"use client";

import { useRef, useState } from "react";
import type { Medicine } from "@/api/types";
import { Button, Combobox } from "@/components/ui";
import { useDebounced } from "@/lib/hooks";
import { medicineLabel } from "@/lib/medicine";
import { useMedicineSearch } from "./api";
import Box from "@mui/material/Box";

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
    <Box component="p" id={errorId} sx={{ mt: 0.5, fontSize: "0.875rem", lineHeight: "1.3rem", color: "error.main" }}>
      {error}
    </Box>
  );

  if (chosen) {
    return (
      <div>
        <Box
          component="p"
          sx={{ mb: 0.75, fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500, color: "text.primary" }}
          aria-hidden
        >
          Medicine
        </Box>
        <Box
          sx={{
            display: "flex",
            minHeight: "40px",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            columnGap: 1.5,
            rowGap: 0.5,
            borderRadius: "4px",
            border: 1,
            borderColor: "outline.main",
            bgcolor: "background.default",
            py: 0.75,
            pl: 1.5,
            pr: 0.5,
          }}
        >
          {/* Never truncated: the strength is part of what was chosen. */}
          <Box component="p" id={id} sx={{ minWidth: "0px", overflowWrap: "break-word" }}>
            <Box
              component="span"
              sx={{
                position: "absolute",
                width: "1px",
                height: "1px",
                p: 0,
                m: "-1px",
                overflow: "hidden",
                clip: "rect(0, 0, 0, 0)",
                whiteSpace: "nowrap",
                border: 0,
              }}
            >
              Medicine {n}:{" "}
            </Box>
            <Box component="span" sx={{ fontWeight: 500 }}>
              {chosen.label || "Chosen medicine"}
            </Box>
            {chosen.generic && (
              <Box component="span" sx={{ ml: 1, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
                {chosen.generic}
              </Box>
            )}
          </Box>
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
            Change medicine
            <Box
              component="span"
              sx={{
                position: "absolute",
                width: "1px",
                height: "1px",
                p: 0,
                m: "-1px",
                overflow: "hidden",
                clip: "rect(0, 0, 0, 0)",
                whiteSpace: "nowrap",
                border: 0,
              }}
            >
              {" "}
              {n}
            </Box>
          </Button>
        </Box>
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
          <Box component="span" sx={{ display: "block", fontSize: "0.875rem", lineHeight: "1.3rem" }}>
            <Box component="span" sx={{ fontWeight: 500 }}>
              {medicineLabel(m)}
            </Box>
            {m.generic_name && (
              <Box
                component="span"
                sx={{ display: "block", fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}
              >
                {m.generic_name}
              </Box>
            )}
          </Box>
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
