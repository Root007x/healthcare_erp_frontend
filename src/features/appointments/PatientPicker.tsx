"use client";

import { useState } from "react";
import type { PatientRef } from "@/api/types";
import { Can, useAuth } from "@/auth/AuthProvider";
import { Button, ButtonLink, ErrorNotice, Ident, Notice, SearchInput, Spinner } from "@/components/ui";
import { useDebounced } from "@/lib/hooks";
import { sexLabel } from "@/lib/labels";
import { usePatientLookup } from "./api";
import Box from "@mui/material/Box";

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
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 1.5,
          borderRadius: "4px",
          border: 1,
          borderColor: "divider",
          bgcolor: "background.default",
          px: 1.5,
          py: 1.25,
        }}
      >
        <Box sx={{ minWidth: "0px" }}>
          <Box component="p" sx={{ fontWeight: 500 }}>
            {value.full_name}
          </Box>
          <Ident sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
            {value.patient_number}
          </Ident>
        </Box>
        {!locked && (
          <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
            Change patient
          </Button>
        )}
      </Box>
    );
  }

  if (!can("patients:read")) {
    return <Notice tone="caution">Finding patients needs the permission patients:read. Ask an administrator.</Notice>;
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
      <Box sx={{ mt: 1 }} aria-live="polite">
        {error ? (
          <ErrorNotice error={error} onRetry={() => refetch()} compact />
        ) : !search ? (
          <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
            Type to search. Patients must be registered before booking.
          </Box>
        ) : !data ? (
          <Box
            component="p"
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 1,
              fontSize: "0.875rem",
              lineHeight: "1.3rem",
              color: "text.muted",
            }}
          >
            <Spinner sx={{ width: "16px", height: "16px" }} /> Searching
          </Box>
        ) : data.items.length === 0 ? (
          <Box
            sx={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 1.5,
              fontSize: "0.875rem",
              lineHeight: "1.3rem",
              color: "text.secondary",
            }}
          >
            <span>No patient matches “{search}”.</span>
            <Can perm="patients:manage">
              <ButtonLink href="/patients/new" size="sm">
                Register patient
              </ButtonLink>
            </Can>
          </Box>
        ) : (
          <Box
            component="ul"
            sx={{
              borderRadius: "12px",
              border: 1,
              borderColor: "divider",
              bgcolor: "background.paper",
              overflow: "hidden",
              opacity: isFetching ? 0.7 : 1,
              "& > :not(:last-child)": { borderBottom: 1, borderColor: "divider" },
            }}
          >
            {data.items.map((p) => (
              <li key={p.id}>
                <Box
                  component="button"
                  type="button"
                  onClick={() => onChange({ id: p.id, patient_number: p.patient_number, full_name: p.full_name })}
                  sx={{
                    display: "flex",
                    width: "100%",
                    flexWrap: "wrap",
                    alignItems: "baseline",
                    justifyContent: "space-between",
                    columnGap: 2,
                    rowGap: 0.25,
                    px: 1.5,
                    py: 1,
                    textAlign: "left",
                    "&:hover": { bgcolor: "background.default" },
                  }}
                >
                  <Box component="span" sx={{ minWidth: "0px" }}>
                    <Box component="span" sx={{ fontWeight: 500 }}>
                      {p.full_name}
                    </Box>{" "}
                    <Box
                      component="span"
                      sx={{ typography: "mono", fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}
                    >
                      {p.patient_number}
                    </Box>
                  </Box>
                  <Box
                    component="span"
                    sx={{
                      fontVariantNumeric: "tabular-nums",
                      fontSize: "0.875rem",
                      lineHeight: "1.3rem",
                      color: "text.muted",
                    }}
                  >
                    {[sexLabel[p.sex], p.age != null ? `${p.age} years` : null, p.phone].filter(Boolean).join(", ")}
                  </Box>
                </Box>
              </li>
            ))}
            {data.total > data.items.length && (
              <Box
                component="li"
                sx={{ px: 1.5, py: 1, fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}
              >
                {data.total - data.items.length} more. Narrow the search to find them.
              </Box>
            )}
          </Box>
        )}
      </Box>
    </div>
  );
}
