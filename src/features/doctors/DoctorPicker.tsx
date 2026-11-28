"use client";

import { useState } from "react";
import type { Doctor } from "@/api/types";
import { useDepartments, useDoctors, useSpecializations } from "@/api/lookups";
import { useAuth } from "@/auth/AuthProvider";
import { Button, ErrorNotice, Field, LoadingBlock, Notice, SearchInput, Select } from "@/components/ui";
import { useDebounced } from "@/lib/hooks";
import { cn } from "@/lib/cn";

/** Choose an active doctor, narrowing by specialization, practice department or name. */
export function DoctorPicker({
  value,
  onChange,
}: {
  value: Doctor | null;
  onChange: (d: Doctor | null) => void;
}) {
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
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3 sm:items-end">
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
      </div>

      {doctors.error ? (
        <ErrorNotice error={doctors.error} onRetry={() => doctors.refetch()} compact />
      ) : doctors.isPending ? (
        <LoadingBlock label="Loading doctors" className="py-6" />
      ) : doctors.data.length === 0 ? (
        <p className="text-sm text-ink-2">No active doctor matches. Clear a filter to see more.</p>
      ) : (
        <ul className="max-h-80 divide-y divide-rule overflow-y-auto rounded-md border border-rule bg-surface">
          {doctors.data.map((d) => (
            <li key={d.id}>
              <button
                type="button"
                onClick={() => onChange(d)}
                className="flex w-full flex-col gap-0.5 px-3 py-2 text-left hover:bg-paper"
              >
                <span className="font-semibold">{d.full_name}</span>
                <DoctorFacts doctor={d} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function DoctorFacts({ doctor, className }: { doctor: Doctor; className?: string }) {
  const facts = [
    doctor.specializations.map((s) => s.name).join(", "),
    doctor.departments.map((d) => d.name).join(", "),
  ].filter(Boolean);
  if (facts.length === 0) return null;
  return <span className={cn("text-sm text-ink-2", className)}>{facts.join(". ")}</span>;
}

export function DoctorSummary({ doctor, onChange }: { doctor: Doctor; onChange?: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-rule bg-paper px-3 py-2.5">
      <div className="flex min-w-0 flex-col">
        <span className="font-semibold">{doctor.full_name}</span>
        <DoctorFacts doctor={doctor} />
      </div>
      {onChange && (
        <Button size="sm" variant="ghost" onClick={onChange}>
          Change doctor
        </Button>
      )}
    </div>
  );
}
