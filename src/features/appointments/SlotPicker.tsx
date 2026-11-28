"use client";

import type { DepartmentRef, Slot } from "@/api/types";
import { ErrorNotice, Field, Input, LoadingBlock, Select } from "@/components/ui";
import { cn } from "@/lib/cn";
import { addDays, formatTime, formatWeekdayDay } from "@/lib/time";
import { useAvailability } from "./api";

/** Hospital days from today through the booking limit (guide 3.3). */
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
    <div className="flex flex-wrap items-end gap-3">
      <div role="group" aria-label="Next seven days" className="flex flex-wrap gap-1.5">
        {quick.map((d, i) => (
          <button
            key={d}
            type="button"
            aria-pressed={value === d}
            onClick={() => onChange(d)}
            className={cn(
              "h-10 rounded-md border px-3 text-sm font-semibold tabular transition-colors",
              value === d
                ? "border-scrub bg-scrub text-white"
                : "border-rule-strong bg-surface text-ink hover:border-ink-3",
            )}
          >
            {i === 0 ? "Today" : i === 1 ? "Tomorrow" : formatWeekdayDay(d)}
          </button>
        ))}
      </div>
      <Field label="Or another day" htmlFor="pick-day" className="w-44">
        <Input
          id="pick-day"
          type="date"
          min={today}
          max={max}
          value={value}
          onChange={(e) => e.target.value && onChange(e.target.value)}
        />
      </Field>
    </div>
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
    <div className="space-y-4">
      {departments.length > 1 && (
        <Field label="Department" htmlFor="slot-dept" className="max-w-xs">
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
        <LoadingBlock label="Finding free times" className="py-6" />
      ) : groups.size === 0 ? (
        <p className="text-sm text-ink-2">
          No free times on {formatWeekdayDay(day)}. The doctor may not work that day, be on leave, or be fully booked.
          Try another day.
        </p>
      ) : (
        <div className={cn("space-y-4", isFetching && "opacity-70 transition-opacity")}>
          {[...groups.values()].map((g) => (
            <fieldset key={g.department.id}>
              <legend className="mb-2 text-sm font-semibold text-ink">{g.department.name}</legend>
              <div className="flex flex-wrap gap-1.5">
                {g.slots.map((s) => (
                  <button
                    key={s.start_at}
                    type="button"
                    aria-pressed={same(s)}
                    aria-label={`${formatTime(s.start_at)} to ${formatTime(s.end_at)}, ${g.department.name}`}
                    onClick={() => onChange(s)}
                    className={cn(
                      "h-10 min-w-[4.5rem] rounded-md border px-3 text-sm font-semibold tabular transition-colors",
                      same(s)
                        ? "border-scrub bg-scrub text-white"
                        : "border-rule-strong bg-surface text-ink hover:border-ink-3",
                    )}
                  >
                    {formatTime(s.start_at)}
                  </button>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      )}
    </div>
  );
}
