"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { api, isApiError } from "@/api/client";
import { useDepartments } from "@/api/lookups";
import type { DepartmentRef, Leave, LeaveClash, Schedule, ScheduleBlock } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  Checkbox,
  ConfirmDialog,
  DateInput,
  DateTimeText,
  DayText,
  Dialog,
  EmptyState,
  ErrorNotice,
  Field,
  FormError,
  IconButton,
  Ident,
  Input,
  LoadingBlock,
  Notice,
  PageHeader,
  Person,
  Section,
  Select,
  StatusMark,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  fieldAria,
} from "@/components/ui";
import { applyServerErrors, serverFormError, TIME_HHMM } from "@/lib/forms";
import { useHospitalToday, useHospitalZone } from "@/lib/hooks";
import { daysBetween, formatDay, WEEKDAYS, zoneShortName } from "@/lib/time";
import { cn } from "@/lib/cn";
import {
  hhmm,
  scheduleKeys,
  toMinutes,
  useDoctorInfo,
  useLeaves,
  useSchedule,
  useUpcomingAppointments,
  wallTime,
  weekdayOf,
  type DoctorInfo,
} from "./api";

/**
 * A doctor's weekly schedule and leave. Shared by /doctors/[doctorId]/schedule and
 * /my-schedule. Editing needs schedules:manage; viewing is checked by the page.
 */
export function ScheduleView({ doctorId, mine = false }: { doctorId: string; mine?: boolean }) {
  const { can } = useAuth();
  const zone = useHospitalZone();
  const { info, loading: infoLoading } = useDoctorInfo(doctorId);
  const schedule = useSchedule(doctorId);
  const [editing, setEditing] = useState(false);
  const manage = can("schedules:manage");

  const title = mine ? "My schedule" : info.name ? `${info.name}: schedule and leave` : "Schedule and leave";

  return (
    <>
      <PageHeader
        title={title}
        back={mine ? undefined : can("staff:read") ? { href: `/admin/staff/${doctorId}`, label: "Staff record" } : undefined}
        description={`Weekly clinic hours and leave. Times are hospital time (${zoneShortName(zone)}), wherever you are.`}
      />

      {info.isActive === false && (
        <Notice tone="caution" className="mb-5" title="This doctor's staff record is deactivated">
          They can&apos;t be booked whatever the schedule says.
        </Notice>
      )}

      <div className="space-y-6">
        <Section
          title="Weekly schedule"
          description="The same every week. Patients can be booked into these hours, in slots of the length shown."
          actions={
            manage &&
            !editing &&
            schedule.data && (
              <Button onClick={() => setEditing(true)} disabled={infoLoading}>
                Edit week
              </Button>
            )
          }
        >
          {schedule.error ? (
            <ErrorNotice error={schedule.error} onRetry={() => schedule.refetch()} />
          ) : !schedule.data ? (
            <LoadingBlock label="Loading the schedule" />
          ) : editing ? (
            <WeekEditor
              doctorId={doctorId}
              schedule={schedule.data}
              info={info}
              onDone={() => setEditing(false)}
            />
          ) : (
            <WeekGrid blocks={schedule.data.blocks} />
          )}
        </Section>

        <LeaveSection doctorId={doctorId} />
      </div>
    </>
  );
}

/* ------------------------------------------------------------- week grid */

function sortBlocks<T extends { weekday: number; start_time: string }>(blocks: T[]): T[] {
  return [...blocks].sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time));
}

function WeekGrid({ blocks }: { blocks: ScheduleBlock[] }) {
  if (blocks.length === 0) {
    return (
      <EmptyState title="No weekly hours set" className="py-8">
        Nobody can book this doctor until clinic hours are added.
      </EmptyState>
    );
  }
  const sorted = sortBlocks(blocks);
  return (
    <div className="grid overflow-hidden rounded-md border border-rule lg:grid-cols-7">
      {WEEKDAYS.map((d) => {
        const day = sorted.filter((b) => b.weekday === d.value);
        return (
          <div
            key={d.value}
            className="flex gap-3 border-b border-rule px-3 py-2.5 last:border-b-0 lg:block lg:border-b-0 lg:border-r lg:last:border-r-0"
          >
            <h3 className="w-12 shrink-0 text-sm font-semibold text-ink lg:mb-2 lg:w-auto">
              <span className="lg:hidden">{d.short}</span>
              <span className="hidden lg:inline">{d.label}</span>
            </h3>
            {day.length === 0 ? (
              <p className="text-sm text-ink-3">No clinic</p>
            ) : (
              <ul className="flex flex-1 flex-wrap gap-2 lg:block lg:space-y-2">
                {day.map((b, i) => {
                  const length = toMinutes(hhmm(b.end_time)) - toMinutes(hhmm(b.start_time));
                  return (
                    <li key={b.id ?? i} className="min-w-36 rounded border-l-[3px] border-scrub bg-paper px-2 py-1.5">
                      <p className="tabular text-sm font-semibold">
                        {hhmm(b.start_time)} to {hhmm(b.end_time)}
                      </p>
                      <p className="text-sm text-ink-2">{b.department.name}</p>
                      <p className="text-xs text-ink-3 tabular">
                        {b.slot_minutes}-minute slots, {Math.floor(length / b.slot_minutes)} in all
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------ week editor */

interface BlockRow {
  weekday: string;
  start_time: string;
  end_time: string;
  slot_minutes: string;
  department_id: string;
}

function makeSchema(allowed: Set<string> | null, names: Map<string, string>) {
  const row = z.object({
    weekday: z.string(),
    start_time: z.string(),
    end_time: z.string(),
    slot_minutes: z.string(),
    department_id: z.string(),
  });
  return z
    .object({ blocks: z.array(row).max(50, "A week can have at most 50 blocks.") })
    .superRefine((v, ctx) => {
      const issue = (i: number, field: keyof BlockRow, message: string) =>
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["blocks", i, field], message });
      const valid: { i: number; weekday: number; start: number; end: number }[] = [];
      v.blocks.forEach((b, i) => {
        let ok = true;
        const wd = Number(b.weekday);
        if (!Number.isInteger(wd) || wd < 1 || wd > 7) {
          issue(i, "weekday", "Choose a day.");
          ok = false;
        }
        if (!TIME_HHMM.test(b.start_time)) {
          issue(i, "start_time", "Use HH:MM.");
          ok = false;
        }
        if (!TIME_HHMM.test(b.end_time)) {
          issue(i, "end_time", "Use HH:MM.");
          ok = false;
        }
        const slot = Number(b.slot_minutes);
        if (!Number.isInteger(slot) || slot < 5 || slot > 240) {
          issue(i, "slot_minutes", "5 to 240 minutes.");
          ok = false;
        }
        if (!b.department_id) {
          issue(i, "department_id", "Choose a department.");
          ok = false;
        } else if (allowed && !allowed.has(b.department_id)) {
          issue(
            i,
            "department_id",
            `${names.get(b.department_id) ?? "This department"} isn't one of the doctor's active practice departments.`,
          );
          ok = false;
        }
        if (!ok) return;
        const start = toMinutes(b.start_time);
        const end = toMinutes(b.end_time);
        if (start >= end) {
          issue(i, "end_time", "Must be after the start.");
          return;
        }
        if ((end - start) % slot !== 0) {
          issue(i, "end_time", `The length (${end - start} minutes) must be a whole number of ${slot}-minute slots.`);
          return;
        }
        valid.push({ i, weekday: wd, start, end });
      });
      // No overlaps on the same weekday, whatever the department.
      for (let a = 0; a < valid.length; a++) {
        for (let b = a + 1; b < valid.length; b++) {
          const x = valid[a];
          const y = valid[b];
          if (x.weekday === y.weekday && x.start < y.end && y.start < x.end) {
            const day = WEEKDAYS[x.weekday - 1].label;
            issue(y.i, "start_time", `Overlaps another ${day} block (${v.blocks[x.i].start_time} to ${v.blocks[x.i].end_time}).`);
          }
        }
      }
    });
}

type WeekForm = { blocks: BlockRow[] };

function toRows(blocks: ScheduleBlock[]): BlockRow[] {
  return sortBlocks(blocks).map((b) => ({
    weekday: String(b.weekday),
    start_time: hhmm(b.start_time),
    end_time: hhmm(b.end_time),
    slot_minutes: String(b.slot_minutes),
    department_id: b.department.id,
  }));
}

function WeekEditor({
  doctorId,
  schedule,
  info,
  onDone,
}: {
  doctorId: string;
  schedule: Schedule;
  info: DoctorInfo;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const today = useHospitalToday();
  const activeDepartments = useDepartments();
  const [pending, setPending] = useState<WeekForm | null>(null);

  // Department choices: the doctor's active practice departments. Departments only seen in
  // existing blocks are listed too, so a block in a department no longer allowed shows why.
  const { options, allowed, names } = useMemo(() => {
    const names = new Map<string, string>();
    const opts: DepartmentRef[] = [];
    const add = (d: DepartmentRef) => {
      if (names.has(d.id)) return;
      names.set(d.id, d.name);
      opts.push(d);
    };
    const practice = info.practiceDepartments;
    if (practice) practice.forEach(add);
    else activeDepartments.data?.forEach((d) => add({ id: d.id, name: d.name, code: d.code }));
    const allowedSet = practice ? new Set(practice.map((d) => d.id)) : null;
    schedule.blocks.forEach((b) => add(b.department));
    return { options: opts, allowed: allowedSet, names };
  }, [info.practiceDepartments, activeDepartments.data, schedule.blocks]);

  const schema = useMemo(() => makeSchema(allowed, names), [allowed, names]);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isDirty },
  } = useForm<WeekForm>({
    resolver: zodResolver(schema),
    defaultValues: { blocks: toRows(schedule.blocks) },
  });
  const { fields, append, remove, replace } = useFieldArray({ control, name: "blocks" });

  const firstDept = info.practiceDepartments?.[0]?.id ?? options[0]?.id ?? "";

  const upcoming = useUpcomingAppointments(doctorId, today, !!pending);

  const save = async (form: WeekForm) => {
    const body = {
      blocks: form.blocks.map((b) => ({
        department_id: b.department_id,
        weekday: Number(b.weekday),
        start_time: b.start_time,
        end_time: b.end_time,
        slot_minutes: Number(b.slot_minutes),
      })),
    };
    try {
      const next = await api.put<Schedule>(`/doctors/${doctorId}/schedule`, body);
      if (next && typeof next === "object" && "blocks" in next) qc.setQueryData(scheduleKeys.schedule(doctorId), next);
      void qc.invalidateQueries({ queryKey: scheduleKeys.schedule(doctorId) });
      void qc.invalidateQueries({ queryKey: ["appointments", "availability"] });
      toast.success(body.blocks.length ? "Week saved" : "Week cleared");
      onDone();
    } catch (err) {
      if (isApiError(err) && err.status === 422) applyServerErrors(err, setError, ["blocks"]);
      throw err;
    }
  };

  const blockError = (i: number, f: keyof BlockRow) => errors.blocks?.[i]?.[f]?.message;
  const rootError = errors.blocks?.root?.message ?? errors.blocks?.message;

  return (
    <form onSubmit={handleSubmit((v) => setPending(v))} noValidate className="space-y-4">
      {!info.practiceDepartments && (
        <Notice tone="caution">
          The doctor&apos;s practice departments couldn&apos;t be read (it needs staff:read), so every active department is
          offered. The server refuses blocks outside the doctor&apos;s practice departments.
        </Notice>
      )}
      {info.practiceDepartments && info.practiceDepartments.length === 0 && (
        <Notice tone="caution" title="This doctor has no active practice departments">
          Add one on the staff record before setting hours.
        </Notice>
      )}
      {rootError && <FormError message={rootError} />}

      {fields.length === 0 ? (
        <p className="rounded-md border border-dashed border-rule-strong px-4 py-6 text-center text-sm text-ink-2">
          No blocks. Saving an empty week clears the doctor&apos;s hours, so nobody can book them.
        </p>
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>Day</TH>
              <TH>Starts</TH>
              <TH>Ends</TH>
              <TH>Slot length (minutes)</TH>
              <TH>Department</TH>
              <TH>
                <span className="sr-only">Remove</span>
              </TH>
            </tr>
          </THead>
          <TBody>
            {fields.map((f, i) => {
              const id = (k: string) => `block-${i}-${k}`;
              return (
                <TR key={f.id}>
                  <TD className="min-w-32">
                    <Cell label="Day" id={id("weekday")} error={blockError(i, "weekday")}>
                      <Select {...fieldAria(id("weekday"), blockError(i, "weekday"))} {...register(`blocks.${i}.weekday`)}>
                        {WEEKDAYS.map((d) => (
                          <option key={d.value} value={String(d.value)}>
                            {d.label}
                          </option>
                        ))}
                      </Select>
                    </Cell>
                  </TD>
                  <TD className="min-w-28">
                    <Cell label="Starts" id={id("start")} error={blockError(i, "start_time")}>
                      <Input type="time" step={60} {...fieldAria(id("start"), blockError(i, "start_time"))} {...register(`blocks.${i}.start_time`)} />
                    </Cell>
                  </TD>
                  <TD className="min-w-28">
                    <Cell label="Ends" id={id("end")} error={blockError(i, "end_time")}>
                      <Input type="time" step={60} {...fieldAria(id("end"), blockError(i, "end_time"))} {...register(`blocks.${i}.end_time`)} />
                    </Cell>
                  </TD>
                  <TD className="min-w-24">
                    <Cell label="Slot length in minutes" id={id("slot")} error={blockError(i, "slot_minutes")}>
                      <Input
                        type="number"
                        min={5}
                        max={240}
                        step={5}
                        inputMode="numeric"
                        {...fieldAria(id("slot"), blockError(i, "slot_minutes"))}
                        {...register(`blocks.${i}.slot_minutes`)}
                      />
                    </Cell>
                  </TD>
                  <TD className="min-w-48">
                    <Cell label="Department" id={id("dept")} error={blockError(i, "department_id")}>
                      <Select {...fieldAria(id("dept"), blockError(i, "department_id"))} {...register(`blocks.${i}.department_id`)}>
                        <option value="">Choose</option>
                        {options.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                            {allowed && !allowed.has(d.id) ? " (not allowed)" : ""}
                          </option>
                        ))}
                      </Select>
                    </Cell>
                  </TD>
                  <TD>
                    <IconButton label={`Remove block ${i + 1}`} onClick={() => remove(i)}>
                      <Trash2 className="size-4" />
                    </IconButton>
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <Button
            icon={<Plus className="size-4" />}
            onClick={() =>
              append({ weekday: "1", start_time: "09:00", end_time: "13:00", slot_minutes: "15", department_id: firstDept })
            }
            disabled={fields.length >= 50}
          >
            Add block
          </Button>
          {fields.length > 0 && (
            <Button variant="quiet-danger" onClick={() => replace([])}>
              Remove all blocks
            </Button>
          )}
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!isDirty}>
            Save week
          </Button>
        </div>
      </div>
      <p className="text-xs text-ink-3">
        Up to 50 blocks. Each block is a whole number of slots long and can&apos;t overlap another block that day, even in
        another department.
      </p>

      <ConfirmDialog
        open={!!pending}
        onOpenChange={(o) => !o && setPending(null)}
        title={pending && pending.blocks.length === 0 ? "Clear the whole week?" : "Save the new week?"}
        confirmLabel={pending && pending.blocks.length === 0 ? "Clear the week" : "Save week"}
        tone={pending && pending.blocks.length === 0 ? "danger" : "primary"}
        onConfirm={() => save(pending!)}
      >
        <p>
          Existing bookings are not moved or cancelled. Appointments that fall outside the new hours stay booked; reschedule
          or cancel them from the appointment if needed.
        </p>
        {pending && <UpcomingList query={upcoming} blocks={pending.blocks} names={names} />}
      </ConfirmDialog>
    </form>
  );
}

function Cell({ label, id, error, children }: { label: string; id: string; error?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} className="mt-1 text-xs text-alert" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function UpcomingList({
  query,
  blocks,
  names,
}: {
  query: ReturnType<typeof useUpcomingAppointments>;
  blocks: BlockRow[];
  names: Map<string, string>;
}) {
  const { can } = useAuth();
  if (!can("appointments:read")) {
    return <Notice tone="caution">You can&apos;t see appointments (appointments:read), so existing bookings can&apos;t be checked here.</Notice>;
  }
  if (query.error) return <ErrorNotice error={query.error} compact onRetry={() => query.refetch()} />;
  if (!query.data) return <LoadingBlock label="Checking upcoming bookings" className="py-4" />;
  const list = query.data;
  if (list.length === 0) return <p className="text-ink">The doctor has no upcoming bookings.</p>;

  const outside = (a: (typeof list)[number]) => {
    if (!a.start_at) return false;
    const wd = weekdayOf(a.queue_date);
    const t = toMinutes(wallTime(a.start_at));
    return !blocks.some(
      (b) =>
        Number(b.weekday) === wd &&
        b.department_id === a.department.id &&
        toMinutes(b.start_time) <= t &&
        t < toMinutes(b.end_time),
    );
  };
  const outsideCount = list.filter(outside).length;
  const shown = list.slice(0, 30);

  return (
    <div className="space-y-2">
      <p className="font-semibold text-ink">
        {list.length} upcoming booking{list.length === 1 ? "" : "s"}
        {outsideCount > 0 ? `, ${outsideCount} outside the new hours` : ", all inside the new hours"}.
      </p>
      <div className="max-h-64 overflow-y-auto">
        <Table>
          <THead>
            <tr>
              <TH>Day</TH>
              <TH>Time</TH>
              <TH>Patient</TH>
              <TH>Department</TH>
              <TH>
                <span className="sr-only">Fits</span>
              </TH>
            </tr>
          </THead>
          <TBody>
            {shown.map((a) => (
              <TR key={a.id}>
                <TD>
                  <Link href={`/appointments/${a.id}`} target="_blank" className="text-scrub hover:underline">
                    {formatDay(a.queue_date)}
                  </Link>
                </TD>
                <TD className="tabular">{a.start_at ? wallTime(a.start_at) : "–"}</TD>
                <TD>
                  <Ident>{a.patient.patient_number}</Ident>
                </TD>
                <TD>{names.get(a.department.id) ?? a.department.name}</TD>
                <TD>{outside(a) && <StatusMark tone="caution">Outside new hours</StatusMark>}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </div>
      {list.length > shown.length && <p className="text-xs text-ink-3">And {list.length - shown.length} more.</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ leave */

function LeaveSection({ doctorId }: { doctorId: string }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const today = useHospitalToday();
  const [includePast, setIncludePast] = useState(false);
  const { data, error, refetch, isFetching } = useLeaves(doctorId, includePast);
  const [adding, setAdding] = useState(false);
  const [cancelling, setCancelling] = useState<Leave | null>(null);
  const manage = can("schedules:manage");

  const rows = useMemo(() => [...(data ?? [])].sort((a, b) => a.start_date.localeCompare(b.start_date)), [data]);

  return (
    <Section
      title="Leave"
      description="Days off, both ends included. Nobody can be booked with the doctor on these days."
      actions={
        <>
          <Checkbox label="Show past leave" checked={includePast} onChange={(e) => setIncludePast(e.target.checked)} />
          {manage && (
            <Button variant="primary" onClick={() => setAdding(true)}>
              Record leave
            </Button>
          )}
        </>
      }
    >
      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : !data ? (
        <LoadingBlock label="Loading leave" />
      ) : rows.length === 0 ? (
        <p className="py-4 text-sm text-ink-2">{includePast ? "No leave recorded." : "No current or upcoming leave."}</p>
      ) : (
        <div className={cn(isFetching && "opacity-70 transition-opacity")}>
          <Table>
            <THead>
              <tr>
                <TH>From</TH>
                <TH>To</TH>
                <TH align="right">Days</TH>
                <TH>Reason</TH>
                <TH>Status</TH>
                <TH>Recorded</TH>
                {manage && (
                  <TH>
                    <span className="sr-only">Actions</span>
                  </TH>
                )}
              </tr>
            </THead>
            <TBody>
              {rows.map((l) => {
                const ended = l.end_date < today;
                const started = l.start_date <= today;
                return (
                  <TR key={l.id} muted={ended}>
                    <TD>
                      <DayText day={l.start_date} />
                    </TD>
                    <TD>
                      <DayText day={l.end_date} />
                    </TD>
                    <TD align="right">{daysBetween(l.start_date, l.end_date) + 1}</TD>
                    <TD>{l.reason ?? <span className="text-ink-3">–</span>}</TD>
                    <TD>
                      {ended ? (
                        <StatusMark tone="muted">Over</StatusMark>
                      ) : started ? (
                        <StatusMark tone="caution">On leave now</StatusMark>
                      ) : (
                        <StatusMark tone="calm">Upcoming</StatusMark>
                      )}
                    </TD>
                    <TD className="text-ink-2">
                      {l.created_at ? <DateTimeText iso={l.created_at} /> : null}
                      {l.created_by !== undefined && (
                        <span className="block text-xs">
                          <Person person={l.created_by} />
                        </span>
                      )}
                    </TD>
                    {manage && (
                      <TD>
                        {!ended && (
                          <Button size="sm" variant="quiet-danger" onClick={() => setCancelling(l)}>
                            Cancel leave
                          </Button>
                        )}
                      </TD>
                    )}
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </div>
      )}

      {manage && <LeaveDialog doctorId={doctorId} open={adding} onOpenChange={setAdding} />}
      <ConfirmDialog
        open={!!cancelling}
        onOpenChange={(o) => !o && setCancelling(null)}
        title="Cancel this leave?"
        confirmLabel="Cancel leave"
        tone="danger"
        onConfirm={async () => {
          if (!cancelling) return;
          try {
            await api.delete(`/doctors/${doctorId}/leaves/${cancelling.id}`);
          } finally {
            void qc.invalidateQueries({ queryKey: scheduleKeys.leavesOf(doctorId) });
          }
          toast.success("Leave cancelled");
        }}
      >
        {cancelling && (
          <p>
            Leave from {formatDay(cancelling.start_date)} to {formatDay(cancelling.end_date)} is removed and the doctor can be
            booked on those days again, within their weekly hours.
          </p>
        )}
      </ConfirmDialog>
    </Section>
  );
}

const leaveSchema = z
  .object({
    start_date: z.string().min(1, "Choose the first day."),
    end_date: z.string().min(1, "Choose the last day."),
    reason: z
      .string()
      .trim()
      .max(200, "Keep it under 200 characters.")
      .transform((v) => (v === "" ? null : v)),
  })
  .superRefine((v, ctx) => {
    if (!v.start_date || !v.end_date) return;
    if (v.end_date < v.start_date) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["end_date"], message: "Can't be before the first day." });
    } else if (daysBetween(v.start_date, v.end_date) > 365) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["end_date"], message: "Leave can be at most a year long." });
    }
  });
type LeaveIn = z.input<typeof leaveSchema>;
type LeaveOut = z.output<typeof leaveSchema>;

function LeaveDialog({ doctorId, open, onOpenChange }: { doctorId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const today = useHospitalToday();
  const [topError, setTopError] = useState<unknown>(null);
  const [clashes, setClashes] = useState<LeaveClash[] | null>(null);
  const [pastConfirmed, setPastConfirmed] = useState<string | null>(null);
  const [askPast, setAskPast] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    control,
    formState: { errors: e, isSubmitting },
  } = useForm<LeaveIn, unknown, LeaveOut>({
    resolver: zodResolver(leaveSchema),
    defaultValues: { start_date: "", end_date: "", reason: "" },
  });
  const start = useWatch({ control, name: "start_date" });

  const close = (o: boolean) => {
    if (!o) {
      reset();
      setTopError(null);
      setClashes(null);
      setPastConfirmed(null);
      setAskPast(false);
    }
    onOpenChange(o);
  };

  const onSubmit = async (v: LeaveOut) => {
    setTopError(null);
    // Leave can be recorded for past days (guide 11.3); make sure that's meant.
    if (v.start_date < today && pastConfirmed !== v.start_date) {
      setAskPast(true);
      return;
    }
    try {
      await api.post<Leave>(`/doctors/${doctorId}/leaves`, {
        start_date: v.start_date,
        end_date: v.end_date,
        ...(v.reason ? { reason: v.reason } : {}),
      });
      void qc.invalidateQueries({ queryKey: scheduleKeys.leavesOf(doctorId) });
      void qc.invalidateQueries({ queryKey: ["appointments", "availability"] });
      toast.success("Leave recorded");
      close(false);
    } catch (err) {
      if (isApiError(err) && err.status === 409) {
        const appts = err.body.appointments as LeaveClash[] | undefined;
        setClashes(Array.isArray(appts) && appts.length ? appts : null);
        setTopError(err);
        return;
      }
      setClashes(null);
      setTopError(serverFormError(err, setError, ["start_date", "end_date", "reason"]));
    }
  };

  const needsPastConfirm = askPast && !!start && start < today && pastConfirmed !== start;

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title="Record leave"
      description="Both days are included. The doctor can't be booked on any of these days."
      size={clashes ? "lg" : "md"}
      dismissable={!isSubmitting}
      footer={
        <>
          <Button variant="ghost" onClick={() => close(false)} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form="leave-form" variant="primary" loading={isSubmitting} disabled={needsPastConfirm}>
            {clashes ? "Try again" : "Record leave"}
          </Button>
        </>
      }
    >
      <form id="leave-form" onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <FormError error={topError} />
        {clashes && (
          <div className="space-y-2">
            <p className="text-sm text-ink-2">
              Open each appointment to reschedule or cancel it, then try again. They open in a new tab so this form stays here.
            </p>
            <Table>
              <THead>
                <tr>
                  <TH>Patient</TH>
                  <TH>Day</TH>
                  <TH>Time</TH>
                  <TH>
                    <span className="sr-only">Open</span>
                  </TH>
                </tr>
              </THead>
              <TBody>
                {clashes.map((a) => (
                  <TR key={a.id}>
                    <TD>
                      <Ident>{a.patient_number}</Ident>
                    </TD>
                    <TD>
                      <DayText day={a.queue_date} />
                    </TD>
                    <TD className="tabular">{a.start_at ? wallTime(a.start_at) : "Walk-in"}</TD>
                    <TD>
                      <Link
                        href={`/appointments/${a.id}`}
                        target="_blank"
                        rel="noopener"
                        className="text-sm font-semibold text-scrub hover:underline"
                      >
                        Open appointment
                      </Link>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First day" htmlFor="leave-start" error={e.start_date?.message} required>
            <DateInput {...fieldAria("leave-start", e.start_date?.message)} {...register("start_date")} />
          </Field>
          <Field label="Last day" htmlFor="leave-end" error={e.end_date?.message} required>
            <DateInput {...fieldAria("leave-end", e.end_date?.message)} min={start || undefined} {...register("end_date")} />
          </Field>
          <Field label="Reason" htmlFor="leave-reason" error={e.reason?.message} hint="Like Conference or Annual leave." optional className="sm:col-span-2">
            <Input {...fieldAria("leave-reason", e.reason?.message, true)} maxLength={200} {...register("reason")} />
          </Field>
        </div>
        {askPast && start && start < today && (
          <Notice tone="caution" title="This leave starts in the past">
            <p>
              It starts on {formatDay(start)}, before today. Leave that has ended can&apos;t be cancelled later.
            </p>
            <div className="mt-2">
              <Checkbox
                label="Yes, record leave for these past days"
                checked={pastConfirmed === start}
                onChange={(ev) => setPastConfirmed(ev.target.checked ? start : null)}
              />
            </div>
          </Notice>
        )}
      </form>
    </Dialog>
  );
}
