"use client";

import type { DepartmentRef, Slot } from "@/api/types";
import { DateInput, ErrorNotice, Field, LoadingBlock, Select } from "@/components/ui";
import { addDays, formatTime, formatWeekdayDay } from "@/lib/time";
import { useAvailability } from "./api";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import type { SxProps, Theme } from "@mui/material/styles";

/** Hospital days from today through the booking limit (guide 3.3). */
/**
 * A day or time to pick: a Material filter chip shape (8px corners, 40px tall). The
 * chosen one is filled primary; the rest outlined. `aria-pressed` carries the state.
 */
function choiceSx(chosen: boolean, minWidth?: number): SxProps<Theme> {
  return {
    height: 40,
    minWidth,
    px: 1.5,
    borderRadius: "8px",
    border: 1,
    typography: "body2",
    fontWeight: 500,
    fontVariantNumeric: "tabular-nums",
    transition: "background-color 150ms, border-color 150ms",
    ...(chosen
      ? { borderColor: "primary.main", bgcolor: "primary.main", color: "primary.contrastText" }
      : {
          borderColor: "outline.main",
          bgcolor: "background.paper",
          color: "text.primary",
          "&:hover": { borderColor: "text.primary", bgcolor: "action.hover" },
        }),
    "&.Mui-focusVisible": { outline: (t) => `2px solid ${t.palette.primary.main}`, outlineOffset: 2 },
  };
}

export function DayPicker({
  value,
  onChange,
  today,
  max,
}: {
  value: string;
  onChange: (day: string) => void;
  today: string;
  max: string;
}) {
  const quick = Array.from({ length: 7 }, (_, i) => addDays(today, i)).filter((d) => d <= max);
  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: 1.5 }}>
      <Box role="group" aria-label="Next seven days" sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, pb: 2.5 }}>
        {quick.map((d, i) => (
          <ButtonBase key={d} aria-pressed={value === d} onClick={() => onChange(d)} sx={choiceSx(value === d)}>
            {i === 0 ? "Today" : i === 1 ? "Tomorrow" : formatWeekdayDay(d)}
          </ButtonBase>
        ))}
      </Box>
      <Field label="Or another day" htmlFor="pick-day" sx={{ width: "176px" }}>
        <DateInput
          id="pick-day"
          min={today}
          max={max}
          value={value}
          onChange={(e) => e.target.value && onChange(e.target.value)}
        />
      </Field>
    </Box>
  );
}

/** Free slots of one doctor on one day, grouped by department. */
export function SlotPicker({
  doctorId,
  day,
  departments,
  department,
  onDepartmentChange,
  value,
  onChange,
}: {
  doctorId: string;
  day: string;
  /** The doctor's practice departments, for the optional filter. */
  departments: DepartmentRef[];
  department: string;
  onDepartmentChange: (id: string) => void;
  value: Slot | null;
  onChange: (slot: Slot) => void;
}) {
  const { data, error, isPending, isFetching, refetch } = useAvailability(doctorId, day, department || null);

  const groups = new Map<string, { department: DepartmentRef; slots: Slot[] }>();
  for (const s of data?.slots ?? []) {
    const g = groups.get(s.department.id) ?? { department: s.department, slots: [] };
    g.slots.push(s);
    groups.set(s.department.id, g);
  }
  const same = (s: Slot) => value?.start_at === s.start_at && value.department.id === s.department.id;

  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
      {departments.length > 1 && (
        <Field label="Department" htmlFor="slot-dept" sx={{ maxWidth: "320px" }}>
          <Select id="slot-dept" value={department} onChange={(e) => onDepartmentChange(e.target.value)}>
            <option value="">All of the doctor&apos;s departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
      )}

      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} compact />
      ) : isPending ? (
        <LoadingBlock label="Finding free times" sx={{ py: 3 }} />
      ) : groups.size === 0 ? (
        <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
          No free times on {formatWeekdayDay(day)}. The doctor may not work that day, be on leave, or be fully booked.
          Try another day.
        </Box>
      ) : (
        <Box sx={{ "& > :not(:last-child)": { mb: 2 }, opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          {[...groups.values()].map((g) => (
            <fieldset key={g.department.id}>
              <Box
                component="legend"
                sx={{ mb: 1, fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500, color: "text.primary" }}
              >
                {g.department.name}
              </Box>
              <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
                {g.slots.map((s) => (
                  <ButtonBase
                    key={s.start_at}
                    aria-pressed={same(s)}
                    aria-label={`${formatTime(s.start_at)} to ${formatTime(s.end_at)}, ${g.department.name}`}
                    onClick={() => onChange(s)}
                    sx={choiceSx(same(s), 72)}
                  >
                    {formatTime(s.start_at)}
                  </ButtonBase>
                ))}
              </Box>
            </fieldset>
          ))}
        </Box>
      )}
    </Box>
  );
}
