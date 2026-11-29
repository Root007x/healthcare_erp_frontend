"use client";

import Link from "next/link";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useAllUsers } from "@/api/lookups";
import type { AuditEvent, User } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  DateInput,
  DateTimeText,
  EmptyState,
  ErrorNotice,
  Field,
  Ident,
  Input,
  LoadingBlock,
  PageHeader,
  Pagination,
  Select,
  Spinner,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  fieldAria,
} from "@/components/ui";
import { usePatient } from "@/features/patients/api";
import { cn } from "@/lib/cn";
import { useDebounced, useOffset, useSearchParamState } from "@/lib/hooks";
import { auditAreas, humanize } from "@/lib/labels";
import { isValidDay } from "@/lib/time";
import { useAuditEvents, usePatientMatches, type AuditFilters } from "./api";

const LIMIT = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXACT = "__exact";

export function AuditPage() {
  return (
    <Guard all={["audit:read"]}>
      <AuditLog />
    </Guard>
  );
}

/* --------------------------------------------------------------- filters */

const KEYS: (keyof AuditFilters)[] = [
  "actor_id",
  "patient_id",
  "action",
  "resource_type",
  "resource_id",
  "occurred_from",
  "occurred_to",
];

const EMPTY: AuditFilters = {
  actor_id: "",
  patient_id: "",
  action: "",
  resource_type: "",
  resource_id: "",
  occurred_from: "",
  occurred_to: "",
};


/** Guide 8: action and resource type up to 60, resource id up to 64, days 1900 to 2999. */
function validate(f: AuditFilters): Partial<Record<keyof AuditFilters, string>> {
  const e: Partial<Record<keyof AuditFilters, string>> = {};
  if (f.actor_id && !UUID.test(f.actor_id)) e.actor_id = "Paste a full account id.";
  if (f.patient_id && !UUID.test(f.patient_id)) e.patient_id = "Paste a full patient id.";
  if (f.action.length > 60) e.action = "At most 60 characters.";
  if (f.resource_type.length > 60) e.resource_type = "At most 60 characters.";
  if (f.resource_id.length > 64) e.resource_id = "At most 64 characters.";
  if (f.occurred_from && !isValidDay(f.occurred_from)) e.occurred_from = "Enter a valid day.";
  if (f.occurred_to && !isValidDay(f.occurred_to)) e.occurred_to = "Enter a valid day.";
  if (!e.occurred_from && !e.occurred_to && f.occurred_from && f.occurred_to && f.occurred_from > f.occurred_to) {
    e.occurred_from = "The first day can't be after the last day.";
  }
  return e;
}

function AuditLog() {
  const { can } = useAuth();
  const [actorId, setParams] = useSearchParamState("actor_id");
  const [patientId] = useSearchParamState("patient_id");
  const [action] = useSearchParamState("action");
  const [resourceType] = useSearchParamState("resource_type");
  const [resourceId] = useSearchParamState("resource_id");
  const [from] = useSearchParamState("occurred_from");
  const [to] = useSearchParamState("occurred_to");
  const [offset, setOffset] = useOffset();

  const applied = useMemo<AuditFilters>(
    () => ({
      actor_id: actorId,
      patient_id: patientId,
      action,
      resource_type: resourceType,
      resource_id: resourceId,
      occurred_from: from,
      occurred_to: to,
    }),
    [actorId, patientId, action, resourceType, resourceId, from, to],
  );
  const appliedKey = JSON.stringify(applied);

  const [draft, setDraft] = useState<AuditFilters>(applied);
  const [exactAction, setExactAction] = useState(
    () => !!applied.action && !(auditAreas as readonly string[]).includes(applied.action),
  );
  const [errors, setErrors] = useState<Partial<Record<keyof AuditFilters, string>>>({});
  // When the applied filters change (link, back button, clear), the form follows them.
  const [syncedKey, setSyncedKey] = useState(appliedKey);
  if (syncedKey !== appliedKey) {
    setSyncedKey(appliedKey);
    setDraft(applied);
    setExactAction(!!applied.action && !(auditAreas as readonly string[]).includes(applied.action));
    setErrors({});
  }

  const set = (k: keyof AuditFilters, v: string) => setDraft((d) => ({ ...d, [k]: v }));

  const write = (f: AuditFilters | null) => {
    const v = (k: keyof AuditFilters) => (f ? f[k].trim() || null : null);
    const extra: Record<string, string | null> = { offset: null };
    for (const k of KEYS) if (k !== "actor_id") extra[k] = v(k);
    setParams(v("actor_id"), extra);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = Object.fromEntries(KEYS.map((k) => [k, draft[k].trim()])) as unknown as AuditFilters;
    const errs = validate(trimmed);
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;
    write(trimmed);
  };

  const hasFilters = KEYS.some((k) => applied[k]);
  const appliedValid = Object.keys(validate(applied)).length === 0;
  const { data, error, isPending, isFetching, refetch } = useAuditEvents(applied, offset, LIMIT, appliedValid);

  const selectValue = exactAction
    ? EXACT
    : draft.action && (auditAreas as readonly string[]).includes(draft.action)
      ? draft.action
      : "";

  return (
    <>
      <PageHeader
        title="Audit log"
        description="Who did what and when, newest first. Each search you run here is itself recorded in the log."
      />

      <form onSubmit={submit} noValidate aria-label="Filter the audit log" className="mb-5 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {can("users:read") ? (
            <ActorPicker value={draft.actor_id} onChange={(v) => set("actor_id", v)} error={errors.actor_id} />
          ) : (
            <Field label="Who (account id)" htmlFor="f-actor" error={errors.actor_id} optional>
              <Input
                {...fieldAria("f-actor", errors.actor_id)}
                value={draft.actor_id}
                onChange={(e) => set("actor_id", e.target.value)}
                placeholder="Paste an account id"
                spellCheck={false}
                className="font-mono text-sm"
              />
            </Field>
          )}

          {can("patients:read") ? (
            <PatientPicker value={draft.patient_id} onChange={(v) => set("patient_id", v)} error={errors.patient_id} />
          ) : (
            <Field label="Patient id" htmlFor="f-patient" error={errors.patient_id} optional>
              <Input
                {...fieldAria("f-patient", errors.patient_id)}
                value={draft.patient_id}
                onChange={(e) => set("patient_id", e.target.value)}
                placeholder="Paste a patient id"
                spellCheck={false}
                className="font-mono text-sm"
              />
            </Field>
          )}

          <Field label="Action" htmlFor="f-action" error={exactAction ? undefined : errors.action} optional>
            <Select
              id="f-action"
              value={selectValue}
              onChange={(e) => {
                const v = e.target.value;
                if (v === EXACT) {
                  setExactAction(true);
                  set("action", "");
                } else {
                  setExactAction(false);
                  set("action", v);
                }
              }}
            >
              <option value="">Any action</option>
              {auditAreas.map((a) => (
                <option key={a} value={a}>
                  {humanize(a)}
                </option>
              ))}
              <option value={EXACT}>One exact action</option>
            </Select>
          </Field>

          {exactAction && (
            <Field
              label="Exact action"
              htmlFor="f-action-exact"
              error={errors.action}
              hint="For example payment.received"
            >
              <Input
                {...fieldAria("f-action-exact", errors.action, true)}
                value={draft.action}
                onChange={(e) => set("action", e.target.value)}
                maxLength={60}
                spellCheck={false}
                className="font-mono text-sm"
              />
            </Field>
          )}

          <Field label="Resource type" htmlFor="f-rtype" error={errors.resource_type} hint="Like invoice, patient or batch" optional>
            <Input
              {...fieldAria("f-rtype", errors.resource_type, true)}
              value={draft.resource_type}
              onChange={(e) => set("resource_type", e.target.value)}
              maxLength={60}
              spellCheck={false}
            />
          </Field>
          <Field label="Resource id" htmlFor="f-rid" error={errors.resource_id} optional>
            <Input
              {...fieldAria("f-rid", errors.resource_id)}
              value={draft.resource_id}
              onChange={(e) => set("resource_id", e.target.value)}
              maxLength={64}
              spellCheck={false}
              className="font-mono text-sm"
            />
          </Field>
          <Field label="From" htmlFor="f-from" error={errors.occurred_from} optional>
            <DateInput
              {...fieldAria("f-from", errors.occurred_from)}
              value={draft.occurred_from}
              min="1900-01-01"
              max="2999-12-31"
              onChange={(e) => set("occurred_from", e.target.value)}
            />
          </Field>
          <Field label="To" htmlFor="f-to" error={errors.occurred_to} optional>
            <DateInput
              {...fieldAria("f-to", errors.occurred_to)}
              value={draft.occurred_to}
              min="1900-01-01"
              max="2999-12-31"
              onChange={(e) => set("occurred_to", e.target.value)}
            />
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" variant="primary">
            Search the log
          </Button>
          {(hasFilters || JSON.stringify(draft) !== JSON.stringify(EMPTY)) && (
            <Button
              variant="ghost"
              onClick={() => {
                setDraft(EMPTY);
                setExactAction(false);
                setErrors({});
                write(null);
              }}
            >
              Clear filters
            </Button>
          )}
          <p className="text-xs text-ink-3">Days are hospital days, both ends included.</p>
        </div>
      </form>

      {!appliedValid ? (
        <ErrorNotice error={new Error("Some filters in the address aren't valid. Correct them and search again.")} />
      ) : error && !data ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending || !data ? (
        <LoadingBlock label="Searching the log" />
      ) : data.items.length === 0 ? (
        <EmptyState title={hasFilters ? "No events match these filters" : "Nothing recorded yet"}>
          {hasFilters ? "Widen the days or remove a filter." : undefined}
        </EmptyState>
      ) : (
        <div className={cn(isFetching && "opacity-70 transition-opacity")}>
          {error && <ErrorNotice error={error} onRetry={() => refetch()} compact className="mb-3" />}
          <EventsTable events={data.items} canOpenPatients={can("patients:read")} />
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="events" />
        </div>
      )}
    </>
  );
}

/* --------------------------------------------------------------- pickers */

const personLabel = (u: Pick<User, "full_name" | "email">) =>
  u.full_name ? `${u.full_name} (${u.email})` : u.email;

function ActorPicker({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string }) {
  const { data: users, isPending, error: loadError } = useAllUsers();
  if (loadError) {
    return (
      <Field label="Who (account id)" htmlFor="f-actor" error={error} hint="The account list couldn't be loaded." optional>
        <Input
          {...fieldAria("f-actor", error, true)}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Paste an account id"
          spellCheck={false}
          className="font-mono text-sm"
        />
      </Field>
    );
  }
  const known = users?.some((u) => u.id === value);
  return (
    <Field label="Who" htmlFor="f-actor" error={error} optional>
      <Select
        {...fieldAria("f-actor", error)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={isPending}
      >
        <option value="">{isPending ? "Loading accounts" : "Anyone"}</option>
        {value && !known && <option value={value}>Account {value}</option>}
        {users?.map((u) => (
          <option key={u.id} value={u.id}>
            {personLabel(u)}
            {!u.is_active ? " (deactivated)" : ""}
          </option>
        ))}
      </Select>
    </Field>
  );
}

function PatientPicker({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string }) {
  const [text, setText] = useState("");
  const search = useDebounced(text.trim(), 300);
  const matches = usePatientMatches(search);
  const chosen = usePatient(value && UUID.test(value) ? value : undefined);

  if (value) {
    return (
      <Field label="Patient" htmlFor="f-patient" error={error} optional>
        <div className="flex h-10 items-center justify-between gap-2 rounded-md border border-rule-strong bg-surface px-3">
          <span className="min-w-0 truncate text-sm">
            {chosen.data ? (
              <>
                <Ident>{chosen.data.patient_number}</Ident> <span className="ml-1">{chosen.data.full_name}</span>
              </>
            ) : chosen.isPending && UUID.test(value) ? (
              <span className="text-ink-3">Loading patient</span>
            ) : (
              <Ident>{value}</Ident>
            )}
          </span>
          <button
            id="f-patient"
            type="button"
            onClick={() => onChange("")}
            className="shrink-0 rounded px-1.5 py-0.5 text-sm font-semibold text-scrub hover:bg-scrub-soft"
          >
            Change
          </button>
        </div>
      </Field>
    );
  }

  const results = search.length >= 2 ? matches.data?.items ?? [] : [];
  return (
    <Field label="Patient" htmlFor="f-patient" error={error} hint="Name, patient number or phone" optional>
      <div className="relative">
        <Input
          {...fieldAria("f-patient", error, true)}
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={100}
          autoComplete="off"
          aria-controls="f-patient-results"
        />
        {search.length >= 2 && (
          <div
            id="f-patient-results"
            className="absolute left-0 right-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-md border border-rule bg-surface p-1 shadow-pop"
          >
            {matches.isFetching && results.length === 0 ? (
              <p className="flex items-center gap-2 px-2.5 py-2 text-sm text-ink-3">
                <Spinner className="size-3.5" /> Searching
              </p>
            ) : matches.error ? (
              <ErrorNotice error={matches.error} compact />
            ) : results.length === 0 ? (
              <p className="px-2.5 py-2 text-sm text-ink-3">No patient matches.</p>
            ) : (
              <ul aria-label="Matching patients">
                {results.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onChange(p.id);
                        setText("");
                      }}
                      className="flex w-full items-baseline gap-2 rounded px-2.5 py-1.5 text-left text-sm hover:bg-scrub-soft focus-visible:bg-scrub-soft focus-visible:shadow-[inset_3px_0_0_var(--color-scrub)] focus-visible:outline-none"
                    >
                      <Ident>{p.patient_number}</Ident>
                      <span className="min-w-0 truncate">{p.full_name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Field>
  );
}

/* ----------------------------------------------------------------- table */

function EventsTable({ events, canOpenPatients }: { events: AuditEvent[]; canOpenPatients: boolean }) {
  return (
    <Table>
      <caption className="sr-only">Audit events, newest first</caption>
      <THead>
        <tr>
          <TH>When</TH>
          <TH>Who</TH>
          <TH>Action</TH>
          <TH>Resource</TH>
          <TH>Patient</TH>
          <TH>Details</TH>
          <TH>Request</TH>
          <TH>IP address</TH>
        </tr>
      </THead>
      <TBody>
        {events.map((e) => (
          <TR key={e.id}>
            <TD>
              <DateTimeText iso={e.at} />
            </TD>
            <TD className="min-w-40">
              {e.actor ? (
                <>
                  <span className="block">{e.actor.full_name || e.actor.email || "Unnamed account"}</span>
                  {e.actor.full_name && e.actor.email && (
                    <span className="block text-xs text-ink-3">{e.actor.email}</span>
                  )}
                </>
              ) : (
                <span className="text-ink-3">System or failed sign-in</span>
              )}
            </TD>
            <TD>
              <Ident>{e.action}</Ident>
            </TD>
            <TD>
              {e.resource_type || e.resource_id ? (
                <>
                  {e.resource_type && <span className="block">{humanize(e.resource_type)}</span>}
                  {e.resource_id && <Ident copy className="text-xs text-ink-2">{e.resource_id}</Ident>}
                </>
              ) : (
                <span className="text-ink-3">–</span>
              )}
            </TD>
            <TD>
              {e.patient_id ? (
                canOpenPatients ? (
                  <Link href={`/patients/${e.patient_id}`} className="whitespace-nowrap text-scrub hover:underline">
                    Open chart
                  </Link>
                ) : (
                  <Ident copy className="text-xs">{e.patient_id}</Ident>
                )
              ) : (
                <span className="text-ink-3">–</span>
              )}
            </TD>
            <TD className="min-w-48">
              <EventDetails details={e.details} />
            </TD>
            <TD>
              {e.request_id ? <Ident copy className="text-xs">{e.request_id}</Ident> : <span className="text-ink-3">–</span>}
            </TD>
            <TD className="tabular whitespace-nowrap">{e.ip ?? <span className="text-ink-3">–</span>}</TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}

/** Details hold ids, numbers, amounts and field names only (guide 3.13). */
function EventDetails({ details }: { details: Record<string, unknown> | null }) {
  const entries = details ? Object.entries(details) : [];
  if (entries.length === 0) return <span className="text-ink-3">–</span>;
  return (
    <details className="group">
      <summary className="cursor-pointer list-none text-sm text-scrub hover:underline [&::-webkit-details-marker]:hidden">
        <span className="group-open:hidden">Show {entries.length === 1 ? "1 detail" : `${entries.length} details`}</span>
        <span className="hidden group-open:inline">Hide details</span>
      </summary>
      <dl className="mt-2 space-y-1.5 text-sm">
        {entries.map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="text-xs text-ink-3">{humanize(k)}</dt>
            <dd className="break-words text-ink">
              <DetailValue value={v} />
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function DetailValue({ value }: { value: unknown }): ReactNode {
  if (value === null || value === undefined || value === "") return <span className="text-ink-3">–</span>;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return <span className="tabular">{value}</span>;
  if (typeof value === "string") {
    if (UUID.test(value) || /^[A-Z]{1,5}-\d{3,}$/.test(value)) return <Ident copy>{value}</Ident>;
    return <span className="tabular">{value}</span>;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="text-ink-3">None</span>;
    return (
      <span className="flex flex-wrap gap-x-2 gap-y-0.5">
        {value.map((v, i) => (
          <span key={i}>
            <DetailValue value={v} />
            {i < value.length - 1 ? "," : ""}
          </span>
        ))}
      </span>
    );
  }
  if (typeof value === "object") {
    return (
      <span className="block space-y-0.5 border-l border-rule pl-2">
        {Object.entries(value as Record<string, unknown>).map(([k, v]) => (
          <span key={k} className="block">
            <span className="text-ink-3">{humanize(k)}: </span>
            <DetailValue value={v} />
          </span>
        ))}
      </span>
    );
  }
  return String(value);
}
