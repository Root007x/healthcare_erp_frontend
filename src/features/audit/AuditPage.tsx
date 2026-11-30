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
import { useDebounced, useOffset, useSearchParamState } from "@/lib/hooks";
import { auditAreas, humanize } from "@/lib/labels";
import { isValidDay } from "@/lib/time";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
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

      <Box
        component="form"
        onSubmit={submit}
        noValidate
        aria-label="Filter the audit log"
        sx={{ mb: 2.5, "& > :not(:last-child)": { mb: 1.5 } }}
      >
        <Box
          sx={{
            display: "grid",
            gap: 1.5,
            gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))", lg: "repeat(4, minmax(0, 1fr))" },
          }}
        >
          {can("users:read") ? (
            <ActorPicker value={draft.actor_id} onChange={(v) => set("actor_id", v)} error={errors.actor_id} />
          ) : (
            <Field label="Who (account id)" htmlFor="f-actor" error={errors.actor_id}>
              <Input
                {...fieldAria("f-actor", errors.actor_id)}
                value={draft.actor_id}
                onChange={(e) => set("actor_id", e.target.value)}
                placeholder="Paste an account id"
                spellCheck={false}
                sx={{
                  fontFamily: "'Roboto Mono', ui-monospace, SFMono-Regular, monospace",
                  fontSize: "0.875rem",
                  lineHeight: "1.3rem",
                }}
              />
            </Field>
          )}

          {can("patients:read") ? (
            <PatientPicker value={draft.patient_id} onChange={(v) => set("patient_id", v)} error={errors.patient_id} />
          ) : (
            <Field label="Patient id" htmlFor="f-patient" error={errors.patient_id}>
              <Input
                {...fieldAria("f-patient", errors.patient_id)}
                value={draft.patient_id}
                onChange={(e) => set("patient_id", e.target.value)}
                placeholder="Paste a patient id"
                spellCheck={false}
                sx={{
                  fontFamily: "'Roboto Mono', ui-monospace, SFMono-Regular, monospace",
                  fontSize: "0.875rem",
                  lineHeight: "1.3rem",
                }}
              />
            </Field>
          )}

          <Field label="Action" htmlFor="f-action" error={exactAction ? undefined : errors.action}>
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
                sx={{
                  fontFamily: "'Roboto Mono', ui-monospace, SFMono-Regular, monospace",
                  fontSize: "0.875rem",
                  lineHeight: "1.3rem",
                }}
              />
            </Field>
          )}

          <Field
            label="Resource type"
            htmlFor="f-rtype"
            error={errors.resource_type}
            hint="Like invoice, patient or batch"
          >
            <Input
              {...fieldAria("f-rtype", errors.resource_type, true)}
              value={draft.resource_type}
              onChange={(e) => set("resource_type", e.target.value)}
              maxLength={60}
              spellCheck={false}
            />
          </Field>
          <Field label="Resource id" htmlFor="f-rid" error={errors.resource_id}>
            <Input
              {...fieldAria("f-rid", errors.resource_id)}
              value={draft.resource_id}
              onChange={(e) => set("resource_id", e.target.value)}
              maxLength={64}
              spellCheck={false}
              sx={{
                fontFamily: "'Roboto Mono', ui-monospace, SFMono-Regular, monospace",
                fontSize: "0.875rem",
                lineHeight: "1.3rem",
              }}
            />
          </Field>
          <Field label="From" htmlFor="f-from" error={errors.occurred_from}>
            <DateInput
              {...fieldAria("f-from", errors.occurred_from)}
              value={draft.occurred_from}
              min="1900-01-01"
              max="2999-12-31"
              onChange={(e) => set("occurred_from", e.target.value)}
            />
          </Field>
          <Field label="To" htmlFor="f-to" error={errors.occurred_to}>
            <DateInput
              {...fieldAria("f-to", errors.occurred_to)}
              value={draft.occurred_to}
              min="1900-01-01"
              max="2999-12-31"
              onChange={(e) => set("occurred_to", e.target.value)}
            />
          </Field>
        </Box>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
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
          <Box component="p" sx={{ fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
            Every filter is optional. Days are hospital days, both ends included.
          </Box>
        </Box>
      </Box>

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
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          {error && <ErrorNotice error={error} onRetry={() => refetch()} compact sx={{ mb: 1.5 }} />}
          <EventsTable events={data.items} canOpenPatients={can("patients:read")} />
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="events" />
        </Box>
      )}
    </>
  );
}

/* --------------------------------------------------------------- pickers */

const personLabel = (u: Pick<User, "full_name" | "email">) => (u.full_name ? `${u.full_name} (${u.email})` : u.email);

function ActorPicker({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string }) {
  const { data: users, isPending, error: loadError } = useAllUsers();
  if (loadError) {
    return (
      <Field label="Who (account id)" htmlFor="f-actor" error={error} hint="The account list couldn't be loaded.">
        <Input
          {...fieldAria("f-actor", error, true)}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Paste an account id"
          spellCheck={false}
          sx={{
            fontFamily: "'Roboto Mono', ui-monospace, SFMono-Regular, monospace",
            fontSize: "0.875rem",
            lineHeight: "1.3rem",
          }}
        />
      </Field>
    );
  }
  const known = users?.some((u) => u.id === value);
  return (
    <Field label="Who" htmlFor="f-actor" error={error}>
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
      <Field label="Patient" htmlFor="f-patient" error={error}>
        <Box
          sx={{
            display: "flex",
            height: "40px",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1,
            borderRadius: "4px",
            border: 1,
            borderColor: "outline.strong",
            bgcolor: "background.paper",
            px: 1.5,
          }}
        >
          <Box
            component="span"
            sx={{
              minWidth: "0px",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              fontSize: "0.875rem",
              lineHeight: "1.3rem",
            }}
          >
            {chosen.data ? (
              <>
                <Ident>{chosen.data.patient_number}</Ident>{" "}
                <Box component="span" sx={{ ml: 0.5 }}>
                  {chosen.data.full_name}
                </Box>
              </>
            ) : chosen.isPending && UUID.test(value) ? (
              <Box component="span" sx={{ color: "text.muted" }}>
                Loading patient
              </Box>
            ) : (
              <Ident>{value}</Ident>
            )}
          </Box>
          <Box
            component="button"
            id="f-patient"
            type="button"
            onClick={() => onChange("")}
            sx={{
              flexShrink: 0,
              borderRadius: "4px",
              px: 0.75,
              py: 0.25,
              fontSize: "0.875rem",
              lineHeight: "1.3rem",
              fontWeight: 500,
              color: "primary.main",
              "&:hover": { bgcolor: "primary.container" },
            }}
          >
            Change
          </Box>
        </Box>
      </Field>
    );
  }

  const results = search.length >= 2 ? (matches.data?.items ?? []) : [];
  return (
    <Field label="Patient" htmlFor="f-patient" error={error} hint="Name, patient number or phone">
      <Box sx={{ position: "relative" }}>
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
          <Box
            id="f-patient-results"
            sx={{
              position: "absolute",
              left: 0,
              right: 0,
              top: "100%",
              zIndex: 20,
              mt: 0.5,
              maxHeight: "288px",
              overflowY: "auto",
              borderRadius: "4px",
              border: 1,
              borderColor: "divider",
              bgcolor: "background.paper",
              p: 0.5,
              boxShadow: 3,
            }}
          >
            {matches.isFetching && results.length === 0 ? (
              <Box
                component="p"
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 1,
                  px: 1.25,
                  py: 1,
                  fontSize: "0.875rem",
                  lineHeight: "1.3rem",
                  color: "text.muted",
                }}
              >
                <Spinner sx={{ width: "14px", height: "14px" }} /> Searching
              </Box>
            ) : matches.error ? (
              <ErrorNotice error={matches.error} compact />
            ) : results.length === 0 ? (
              <Box
                component="p"
                sx={{ px: 1.25, py: 1, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}
              >
                No patient matches.
              </Box>
            ) : (
              <ul aria-label="Matching patients">
                {results.map((p) => (
                  <li key={p.id}>
                    <ButtonBase
                      onClick={() => {
                        onChange(p.id);
                        setText("");
                      }}
                      sx={{
                        display: "flex",
                        width: "100%",
                        justifyContent: "flex-start",
                        alignItems: "baseline",
                        gap: 1,
                        borderRadius: "8px",
                        px: 1.25,
                        py: 0.75,
                        textAlign: "left",
                        typography: "body2",
                        // Same as the combobox's active option: a tint plus a primary bar.
                        "&:hover, &.Mui-focusVisible": {
                          bgcolor: "primary.container",
                          boxShadow: (t) => `inset 3px 0 0 ${t.palette.primary.main}`,
                          outline: "none",
                        },
                      }}
                    >
                      <Ident>{p.patient_number}</Ident>
                      <Box
                        component="span"
                        sx={{ minWidth: "0px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                      >
                        {p.full_name}
                      </Box>
                    </ButtonBase>
                  </li>
                ))}
              </ul>
            )}
          </Box>
        )}
      </Box>
    </Field>
  );
}

/* ----------------------------------------------------------------- table */

function EventsTable({ events, canOpenPatients }: { events: AuditEvent[]; canOpenPatients: boolean }) {
  return (
    <Table>
      <Box
        component="caption"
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
        Audit events, newest first
      </Box>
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
            <TD sx={{ minWidth: "160px" }}>
              {e.actor ? (
                <>
                  <Box component="span" sx={{ display: "block" }}>
                    {e.actor.full_name || e.actor.email || "Unnamed account"}
                  </Box>
                  {e.actor.full_name && e.actor.email && (
                    <Box
                      component="span"
                      sx={{ display: "block", fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}
                    >
                      {e.actor.email}
                    </Box>
                  )}
                </>
              ) : (
                <Box component="span" sx={{ color: "text.muted" }}>
                  System or failed sign-in
                </Box>
              )}
            </TD>
            <TD>
              <Ident>{e.action}</Ident>
            </TD>
            <TD>
              {e.resource_type || e.resource_id ? (
                <>
                  {e.resource_type && (
                    <Box component="span" sx={{ display: "block" }}>
                      {humanize(e.resource_type)}
                    </Box>
                  )}
                  {e.resource_id && (
                    <Ident copy sx={{ fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.secondary" }}>
                      {e.resource_id}
                    </Ident>
                  )}
                </>
              ) : (
                <Box component="span" sx={{ color: "text.muted" }}>
                  –
                </Box>
              )}
            </TD>
            <TD>
              {e.patient_id ? (
                canOpenPatients ? (
                  <Box
                    component={Link}
                    href={`/patients/${e.patient_id}`}
                    sx={{ whiteSpace: "nowrap", color: "primary.main", "&:hover": { textDecoration: "underline" } }}
                  >
                    Open chart
                  </Box>
                ) : (
                  <Ident copy sx={{ fontSize: "0.78rem", lineHeight: "1.1rem" }}>
                    {e.patient_id}
                  </Ident>
                )
              ) : (
                <Box component="span" sx={{ color: "text.muted" }}>
                  –
                </Box>
              )}
            </TD>
            <TD sx={{ minWidth: "192px" }}>
              <EventDetails details={e.details} />
            </TD>
            <TD>
              {e.request_id ? (
                <Ident copy sx={{ fontSize: "0.78rem", lineHeight: "1.1rem" }}>
                  {e.request_id}
                </Ident>
              ) : (
                <Box component="span" sx={{ color: "text.muted" }}>
                  –
                </Box>
              )}
            </TD>
            <TD sx={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
              {e.ip ?? (
                <Box component="span" sx={{ color: "text.muted" }}>
                  –
                </Box>
              )}
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}

/** Details hold ids, numbers, amounts and field names only (guide 3.13). */
function EventDetails({ details }: { details: Record<string, unknown> | null }) {
  const entries = details ? Object.entries(details) : [];
  if (entries.length === 0)
    return (
      <Box component="span" sx={{ color: "text.muted" }}>
        –
      </Box>
    );
  return (
    <Box
      component="details"
      sx={{ "&[open] .when-closed": { display: "none" }, "&:not([open]) .when-open": { display: "none" } }}
    >
      <Box
        component="summary"
        sx={{
          cursor: "pointer",
          listStyle: "none",
          typography: "body2",
          color: "primary.main",
          "&:hover": { textDecoration: "underline" },
          "&::-webkit-details-marker": { display: "none" },
        }}
      >
        <span className="when-closed">Show {entries.length === 1 ? "1 detail" : `${entries.length} details`}</span>
        <span className="when-open">Hide details</span>
      </Box>
      <Box
        component="dl"
        sx={{ mt: 1, "& > :not(:last-child)": { mb: 0.75 }, fontSize: "0.875rem", lineHeight: "1.3rem" }}
      >
        {entries.map(([k, v]) => (
          <Box key={k} sx={{ minWidth: "0px" }}>
            <Box component="dt" sx={{ fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
              {humanize(k)}
            </Box>
            <Box component="dd" sx={{ overflowWrap: "break-word", color: "text.primary" }}>
              <DetailValue value={v} />
            </Box>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

function DetailValue({ value }: { value: unknown }): ReactNode {
  if (value === null || value === undefined || value === "")
    return (
      <Box component="span" sx={{ color: "text.muted" }}>
        –
      </Box>
    );
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number")
    return (
      <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
        {value}
      </Box>
    );
  if (typeof value === "string") {
    if (UUID.test(value) || /^[A-Z]{1,5}-\d{3,}$/.test(value)) return <Ident copy>{value}</Ident>;
    return (
      <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
        {value}
      </Box>
    );
  }
  if (Array.isArray(value)) {
    if (value.length === 0)
      return (
        <Box component="span" sx={{ color: "text.muted" }}>
          None
        </Box>
      );
    return (
      <Box component="span" sx={{ display: "flex", flexWrap: "wrap", columnGap: 1, rowGap: 0.25 }}>
        {value.map((v, i) => (
          <span key={i}>
            <DetailValue value={v} />
            {i < value.length - 1 ? "," : ""}
          </span>
        ))}
      </Box>
    );
  }
  if (typeof value === "object") {
    return (
      <Box
        component="span"
        sx={{ display: "block", "& > :not(:last-child)": { mb: 0.25 }, borderLeft: 1, borderColor: "divider", pl: 1 }}
      >
        {Object.entries(value as Record<string, unknown>).map(([k, v]) => (
          <Box component="span" key={k} sx={{ display: "block" }}>
            <Box component="span" sx={{ color: "text.muted" }}>
              {humanize(k)}:{" "}
            </Box>
            <DetailValue value={v} />
          </Box>
        ))}
      </Box>
    );
  }
  return String(value);
}
