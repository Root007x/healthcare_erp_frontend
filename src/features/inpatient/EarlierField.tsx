"use client";

import { useState } from "react";
import { Checkbox, DateInput, Field, Input } from "@/components/ui";
import { hospitalDayOf, hospitalInstant, hospitalTimeOf, hospitalToday } from "@/lib/time";
import Box from "@mui/material/Box";

/**
 * When something on the ward happened: now unless the person says it was earlier, in
 * hospital time. `since` is the earliest it can be (the admission, or the order).
 */
export function useEarlier(since: string, tooEarly: string) {
  const [earlier, setEarlier] = useState(false);
  const [day, setDay] = useState(hospitalToday);
  const [time, setTime] = useState(() => hospitalTimeOf());
  const today = hospitalToday();
  const firstDay = hospitalDayOf(since);
  const problem = !earlier
    ? undefined
    : !day || !time
      ? "Choose the day and time."
      : day > today || (day === today && time > hospitalTimeOf())
        ? "Can't be in the future."
        : day < firstDay || (day === firstDay && time < hospitalTimeOf(since))
          ? tooEarly
          : undefined;
  return {
    problem,
    /** What to send: undefined means now. */
    at: earlier ? hospitalInstant(day, time) : undefined,
    fields: { earlier, setEarlier, day, setDay, time, setTime, today, firstDay },
  };
}

export function EarlierField({
  id,
  label,
  value: { earlier, setEarlier, day, setDay, time, setTime, today, firstDay },
  error,
}: {
  id: string;
  label: string;
  value: ReturnType<typeof useEarlier>["fields"];
  error?: string;
}) {
  return (
    <>
      <Checkbox checked={earlier} onChange={(e) => setEarlier(e.target.checked)} label={label} />
      {earlier && (
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "1fr 1fr", maxWidth: "420px" }}>
          <Field label="Day" htmlFor={`${id}-day`} required error={error}>
            <DateInput id={`${id}-day`} value={day} min={firstDay} max={today} onChange={(e) => setDay(e.target.value)} />
          </Field>
          <Field label="Time" htmlFor={`${id}-time`} required>
            <Input id={`${id}-time`} type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
        </Box>
      )}
    </>
  );
}
