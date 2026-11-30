"use client";

import { useState } from "react";
import type { PatientRef } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { ErrorNotice, Ident, LoadingBlock, Notice, SearchInput } from "@/components/ui";
import { useDebounced } from "@/lib/hooks";
import { useBillingPatientSearch } from "./api";
import Box from "@mui/material/Box";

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
    <Box sx={{ maxWidth: "576px" }}>
      <SearchInput
        label={label}
        value={draft}
        onChange={setDraft}
        placeholder="Name, P-000123, phone or national ID"
        autoFocus={autoFocus}
      />
      <Box
        component="p"
        role="status"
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
        {count === null ? "" : count === 1 ? "1 patient found" : `${count} patients found`}
      </Box>
      {search && (
        <Box sx={{ mt: 1 }}>
          {error ? (
            <ErrorNotice error={error} onRetry={() => refetch()} compact />
          ) : !data ? (
            <LoadingBlock label="Finding patients" sx={{ py: 2 }} />
          ) : data.items.length === 0 ? (
            <Box component="p" sx={{ py: 1.5, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
              No patient matches “{search}”. Check the spelling or try the phone number.
            </Box>
          ) : (
            <Box component="ul" sx={{ opacity: isFetching ? 0.7 : 1 }} aria-label="Matching patients">
              {data.items.map((p) => (
                <Box
                  component="li"
                  key={p.id}
                  sx={{ borderBottom: 1, borderColor: "divider", "&:last-of-type": { borderBottom: 0 } }}
                >
                  <Box
                    component="button"
                    type="button"
                    onClick={() => onPick({ id: p.id, full_name: p.full_name, patient_number: p.patient_number })}
                    sx={{
                      display: "flex",
                      width: "100%",
                      flexWrap: "wrap",
                      alignItems: "baseline",
                      columnGap: 1.5,
                      rowGap: 0.25,
                      borderRadius: "4px",
                      px: 1,
                      py: 1,
                      textAlign: "left",
                      "&:hover": { bgcolor: "surfaces.high" },
                    }}
                  >
                    <Ident sx={{ color: "text.secondary" }}>{p.patient_number}</Ident>
                    <Box component="span" sx={{ fontWeight: 500 }}>
                      {p.full_name}
                    </Box>
                    <Box
                      component="span"
                      sx={{
                        fontSize: "0.875rem",
                        lineHeight: "1.3rem",
                        color: "text.muted",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {[p.age !== null ? `${p.age} years` : null, p.phone].filter(Boolean).join(" · ")}
                    </Box>
                  </Box>
                </Box>
              ))}
              {data.total > data.items.length && (
                <Box
                  component="li"
                  sx={{ px: 1, pt: 1, fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}
                >
                  Showing {data.items.length} of {data.total}. Type more of the name or the patient number.
                </Box>
              )}
            </Box>
          )}
        </Box>
      )}
    </Box>
  );
}
