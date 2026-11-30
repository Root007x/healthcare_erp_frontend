"use client";

import { useState } from "react";
import type { Doctor } from "@/api/types";
import { useDepartments, useDoctors, useSpecializations } from "@/api/lookups";
import { useAuth } from "@/auth/AuthProvider";
import { Button, ErrorNotice, Field, LoadingBlock, Notice, SearchInput, Select } from "@/components/ui";
import { useDebounced } from "@/lib/hooks";
import Box from "@mui/material/Box";
import type { SxProps, Theme } from "@mui/material/styles";

/** Choose an active doctor, narrowing by specialization, practice department or name. */
export function DoctorPicker({ value, onChange }: { value: Doctor | null; onChange: (d: Doctor | null) => void }) {
  const { can } = useAuth();
  const [draft, setDraft] = useState("");
  const search = useDebounced(draft.trim(), 300);
  const [specialization, setSpecialization] = useState("");
  const [department, setDepartment] = useState("");
  const specs = useSpecializations();
  const depts = useDepartments();
  const filters = {
    ...(specialization ? { specialization_id: specialization } : {}),
    ...(department ? { department_id: department } : {}),
    ...(search ? { search } : {}),
  };
  const doctors = useDoctors(filters);

  if (value) return <DoctorSummary doctor={value} onChange={() => onChange(null)} />;

  if (!can("staff:read")) {
    return <Notice tone="caution">Choosing a doctor needs the permission staff:read. Ask an administrator.</Notice>;
  }

  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 1.5 } }}>
      <Box
        sx={{
          display: "grid",
          gap: 1.5,
          gridTemplateColumns: { sm: "repeat(3, minmax(0, 1fr))" },
          alignItems: { sm: "flex-end" },
        }}
      >
        <SearchInput label="Search doctors by name" value={draft} onChange={setDraft} placeholder="Doctor's name" />
        {can("departments:read") && (
          <>
            <Field label="Specialization" htmlFor="pick-spec">
              <Select id="pick-spec" value={specialization} onChange={(e) => setSpecialization(e.target.value)}>
                <option value="">Any specialization</option>
                {specs.data?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Department" htmlFor="pick-dept">
              <Select id="pick-dept" value={department} onChange={(e) => setDepartment(e.target.value)}>
                <option value="">Any department</option>
                {depts.data?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
          </>
        )}
      </Box>

      {doctors.error ? (
        <ErrorNotice error={doctors.error} onRetry={() => doctors.refetch()} compact />
      ) : doctors.isPending ? (
        <LoadingBlock label="Loading doctors" sx={{ py: 3 }} />
      ) : doctors.data.length === 0 ? (
        <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
          No active doctor matches. Clear a filter to see more.
        </Box>
      ) : (
        <Box
          component="ul"
          sx={{
            maxHeight: "320px",
            "& > :not(:last-child)": { borderBottom: 1, borderColor: "divider" },
            overflowY: "auto",
            borderRadius: "4px",
            border: 1,
            borderColor: "divider",
            bgcolor: "background.paper",
          }}
        >
          {doctors.data.map((d) => (
            <li key={d.id}>
              <Box
                component="button"
                type="button"
                onClick={() => onChange(d)}
                sx={{
                  display: "flex",
                  width: "100%",
                  flexDirection: "column",
                  gap: 0.25,
                  px: 1.5,
                  py: 1,
                  textAlign: "left",
                  "&:hover": { bgcolor: "background.default" },
                }}
              >
                <Box component="span" sx={{ fontWeight: 500 }}>
                  {d.full_name}
                </Box>
                <DoctorFacts doctor={d} />
              </Box>
            </li>
          ))}
        </Box>
      )}
    </Box>
  );
}

export function DoctorFacts({ doctor, className, sx }: { doctor: Doctor; className?: string; sx?: SxProps<Theme> }) {
  const facts = [
    doctor.specializations.map((s) => s.name).join(", "),
    doctor.departments.map((d) => d.name).join(", "),
  ].filter(Boolean);
  if (facts.length === 0) return null;
  return (
    <Box
      component="span"
      className={className}
      sx={[{ typography: "body2", color: "text.secondary" }, ...(Array.isArray(sx) ? sx : sx ? [sx] : [])]}
    >
      {facts.join(". ")}
    </Box>
  );
}

export function DoctorSummary({ doctor, onChange }: { doctor: Doctor; onChange?: () => void }) {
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
      <Box sx={{ display: "flex", minWidth: "0px", flexDirection: "column" }}>
        <Box component="span" sx={{ fontWeight: 500 }}>
          {doctor.full_name}
        </Box>
        <DoctorFacts doctor={doctor} />
      </Box>
      {onChange && (
        <Button size="sm" variant="ghost" onClick={onChange}>
          Change doctor
        </Button>
      )}
    </Box>
  );
}
