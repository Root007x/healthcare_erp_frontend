"use client";

import { useMemo, useState } from "react";
import { useForm, type UseFormReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { isApiError } from "@/api/client";
import type { HistoryCategory, HistoryEntry, HistoryVersion, Severity } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  Checkbox,
  DateInput,
  DateTimeText,
  DayText,
  Dialog,
  EmptyState,
  ErrorNotice,
  Field,
  FormError,
  Input,
  KeyValues,
  LoadingBlock,
  Notice,
  Person,
  ReasonDialog,
  Select,
  Table,
  TBody,
  TD,
  Textarea,
  TH,
  THead,
  Toolbar,
  TR,
  fieldAria,
} from "@/components/ui";
import { lostWriteError } from "@/lib/lostWrite";
import { serverFormError, changedFields } from "@/lib/forms";
import { useHospitalToday } from "@/lib/hooks";
import { historyCategoryLabel, historyStatusLabel, options, severityLabel } from "@/lib/labels";
import {
  addHistoryEntry,
  clinicalKeys,
  fetchHistoryEntry,
  reviseHistoryEntry,
  useHistoryEntry,
  usePatientHistory,
  type HistoryRevisionBody,
} from "./api";
import { HistoryStatusMark, SeverityMark } from "./shared";
import Box from "@mui/material/Box";
import MuiLink from "@mui/material/Link";
import AddRounded from "@mui/icons-material/AddRounded";

const CATEGORIES = Object.keys(historyCategoryLabel) as HistoryCategory[];
const SEVERITIES = Object.keys(severityLabel) as Severity[];
const statusOrder = { active: 0, resolved: 1, entered_in_error: 2 } as const;

/** Medical history by category (guide 3.7). Every view is audited. */
export function PatientHistoryTab({ patientId }: { patientId: string }) {
  const { can } = useAuth();
  const [category, setCategory] = useState<HistoryCategory | "">("");
  const [includeError, setIncludeError] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const { data, error, refetch, isFetching } = usePatientHistory(patientId, category, includeError);
  const canWrite = can("medical_history:write");

  const groups = useMemo(() => {
    if (!data) return [];
    return CATEGORIES.map((c) => ({
      category: c,
      entries: data
        .filter((e) => e.category === c)
        .sort(
          (a, b) =>
            statusOrder[a.current.status] - statusOrder[b.current.status] ||
            a.current.title.localeCompare(b.current.title),
        ),
    })).filter((g) => g.entries.length > 0);
  }, [data]);

  return (
    <>
      <Toolbar>
        <Field label="Category" htmlFor="history-category" sx={{ width: { xs: "100%", sm: "224px" } }}>
          <Select
            id="history-category"
            value={category}
            onChange={(e) => setCategory(e.target.value as HistoryCategory | "")}
          >
            <option value="">All categories</option>
            {options(historyCategoryLabel).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        <Checkbox
          sx={{ pb: 1.25 }}
          label="Show entries withdrawn as entered in error"
          checked={includeError}
          onChange={(e) => setIncludeError(e.target.checked)}
        />
        {canWrite && (
          <Button
            variant="primary"
            sx={{ ml: "auto" }}
            icon={<AddRounded sx={{ fontSize: 16 }} />}
            onClick={() => setAdding(true)}
          >
            Add entry
          </Button>
        )}
      </Toolbar>

      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : !data ? (
        <LoadingBlock label="Loading medical history" />
      ) : groups.length === 0 ? (
        <EmptyState
          title={
            category ? `No ${historyCategoryLabel[category].toLowerCase()} entries` : "No medical history recorded"
          }
        />
      ) : (
        <Box sx={{ "& > :not(:last-child)": { mb: 3 } }} aria-busy={isFetching || undefined}>
          {groups.map((g) => (
            <section key={g.category} aria-labelledby={`hist-${g.category}`}>
              <Box
                component="h3"
                id={`hist-${g.category}`}
                sx={{ mb: 0.5, fontSize: "0.95rem", lineHeight: "1.45rem", fontWeight: 500 }}
              >
                {historyCategoryLabel[g.category]}
              </Box>
              {/* One table per category: from xl, set widths keep the columns aligned across them. */}
              <Table label={`${historyCategoryLabel[g.category]} entries`}>
                <THead>
                  <tr>
                    <TH>Entry</TH>
                    <TH sx={{ width: { xl: "15%" } }}>Severity</TH>
                    <TH sx={{ width: { xl: "15%" } }}>Status</TH>
                    <TH sx={{ width: { xl: "12%" } }}>Onset</TH>
                    <TH sx={{ width: { xl: "20%" } }}>Last recorded</TH>
                  </tr>
                </THead>
                <TBody>
                  {g.entries.map((e) => {
                    const withdrawn = e.current.status === "entered_in_error";
                    return (
                      <TR key={e.id} muted={withdrawn}>
                        {/* Prose: keep it readable when the table scrolls on a phone; a little
                            narrower on a 1024px desk, so the table fits without scrolling. */}
                        <TD sx={{ minWidth: { xs: "224px", lg: "192px" } }}>
                          <MuiLink
                            component="button"
                            type="button"
                            onClick={() => setSelected(e.id)}
                            underline="hover"
                            sx={{
                              textAlign: "left",
                              fontWeight: 500,
                              textUnderlineOffset: "2px",
                              ...(withdrawn && { textDecoration: "line-through", color: "text.muted" }),
                            }}
                          >
                            {e.current.title}
                          </MuiLink>
                          {e.current.details && (
                            <Box component="span" sx={{ display: "block", typography: "body2", color: "text.secondary" }}>
                              {e.current.details}
                            </Box>
                          )}
                        </TD>
                        <TD>
                          <SeverityMark severity={e.current.severity} />
                        </TD>
                        <TD>
                          <HistoryStatusMark status={e.current.status} category={e.category} />
                        </TD>
                        <TD>
                          <DayText day={e.current.onset_date} />
                        </TD>
                        <TD sx={{ color: "text.secondary" }}>
                          <DateTimeText iso={e.current.recorded_at} />
                          <Box
                            component="span"
                            sx={{ display: "block", fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}
                          >
                            <Person person={e.current.recorded_by} />
                          </Box>
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </section>
          ))}
        </Box>
      )}

      {adding && <AddEntryDialog patientId={patientId} defaultCategory={category === "immunization" ? "" : category} onClose={() => setAdding(false)} />}
      {selected && <EntryDialog patientId={patientId} entryId={selected} onClose={() => setSelected(null)} />}
    </>
  );
}

/* ------------------------------------------------------------------ form */

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters.`)
    .transform((v) => (v === "" ? null : v));

function makeSchema(today: string, withReason: boolean) {
  return z.object({
    category: z.enum(CATEGORIES as [HistoryCategory, ...HistoryCategory[]], { message: "Choose a category." }),
    title: z.string().trim().min(2, "Enter at least 2 characters.").max(200, "Keep it under 200 characters."),
    details: optionalText(2000),
    severity: z.string().transform((v) => (v === "" ? null : (v as Severity))),
    status: z.enum(["active", "resolved"]),
    onset_date: z
      .string()
      .refine((v) => v === "" || v <= today, "The onset date can't be in the future.")
      .transform((v) => (v === "" ? null : v)),
    change_reason: withReason
      ? z.string().trim().min(3, "Say why, in at least 3 characters.").max(500, "Keep it under 500 characters.")
      : z.string().optional(),
  });
}

type FormInput = z.input<ReturnType<typeof makeSchema>>;
type FormOutput = z.output<ReturnType<typeof makeSchema>>;
const VERSION_FIELDS = ["title", "details", "severity", "status", "onset_date"] as const;
const FIELDS = ["category", "title", "details", "severity", "status", "onset_date", "change_reason"] as const;

/** The category belongs to the entry, not its versions (it never changes). */
function toForm(v: HistoryVersion | null, category: HistoryCategory | ""): FormInput {
  return {
    category: category as FormInput["category"],
    title: v?.title ?? "",
    details: v?.details ?? "",
    severity: v?.severity ?? "",
    status: v?.status === "resolved" ? "resolved" : "active",
    onset_date: v?.onset_date ?? "",
    change_reason: "",
  };
}

function HistoryFields({
  form,
  revising,
  today,
}: {
  form: UseFormReturn<FormInput, unknown, FormOutput>;
  revising: boolean;
  today: string;
}) {
  const {
    register,
    formState: { errors },
  } = form;
  return (
    <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
      {revising ? (
        <div>
          <Box
            component="p"
            sx={{ mb: 0.75, fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500, color: "text.primary" }}
          >
            Category
          </Box>
          <Box component="p" sx={{ display: "flex", height: "40px", alignItems: "center", color: "text.secondary" }}>
            {historyCategoryLabel[form.getValues("category")]}
          </Box>
        </div>
      ) : (
        <Field label="Category" htmlFor="h-category" error={errors.category?.message} required>
          <Select {...fieldAria("h-category", errors.category?.message)} {...register("category")}>
            <option value="" disabled>
              Choose a category
            </option>
            {/* Guide 3.7: vaccinations go on the vaccination chart; old entries still revise. */}
            {options(historyCategoryLabel)
              .filter((o) => o.value !== "immunization")
              .map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
          </Select>
        </Field>
      )}
      <Field
        label="Title"
        htmlFor="h-title"
        error={errors.title?.message}
        required
        hint="For example: Penicillin, Type 2 diabetes"
      >
        <Input
          {...fieldAria("h-title", errors.title?.message, true)}
          {...register("title")}
          maxLength={200}
          autoComplete="off"
        />
      </Field>
      <Field
        label="Details"
        htmlFor="h-details"
        error={errors.details?.message}
        optional
        sx={{ gridColumn: { sm: "span 2 / span 2" } }}
      >
        <Textarea
          {...fieldAria("h-details", errors.details?.message)}
          {...register("details")}
          rows={3}
          maxLength={2000}
        />
      </Field>
      <Field label="Severity" htmlFor="h-severity" error={errors.severity?.message} optional>
        <Select {...fieldAria("h-severity", errors.severity?.message)} {...register("severity")}>
          <option value="">Not recorded</option>
          {SEVERITIES.map((s) => (
            <option key={s} value={s}>
              {severityLabel[s]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Status" htmlFor="h-status" error={errors.status?.message} required>
        <Select {...fieldAria("h-status", errors.status?.message)} {...register("status")}>
          <option value="active">{historyStatusLabel.active}</option>
          <option value="resolved">{historyStatusLabel.resolved}</option>
        </Select>
      </Field>
      <Field label="Onset" htmlFor="h-onset" error={errors.onset_date?.message} optional>
        <DateInput max={today} {...fieldAria("h-onset", errors.onset_date?.message)} {...register("onset_date")} />
      </Field>
      {revising && (
        <Field
          label="Reason for the change"
          htmlFor="h-reason"
          error={errors.change_reason?.message}
          required
          sx={{ gridColumn: { sm: "span 2 / span 2" } }}
          hint="Kept with the version history, 3 to 500 characters."
        >
          <Textarea
            {...fieldAria("h-reason", errors.change_reason?.message, true)}
            {...register("change_reason")}
            rows={2}
            maxLength={500}
          />
        </Field>
      )}
    </Box>
  );
}

/* ------------------------------------------------------------------- add */

function AddEntryDialog({
  patientId,
  defaultCategory,
  onClose,
}: {
  patientId: string;
  defaultCategory: HistoryCategory | "";
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const today = useHospitalToday();
  const [schema] = useState(() => makeSchema(today, false));
  const [topError, setTopError] = useState<unknown>(null);
  const form = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(schema),
    defaultValues: toForm(null, defaultCategory),
  });
  const {
    handleSubmit,
    setError,
    formState: { isSubmitting },
  } = form;

  const onSubmit = async (v: FormOutput) => {
    setTopError(null);
    try {
      const created = await addHistoryEntry(patientId, {
        category: v.category,
        title: v.title,
        details: v.details,
        severity: v.severity,
        status: v.status,
        onset_date: v.onset_date,
      });
      toast.success(`${historyCategoryLabel[created.category]} recorded`);
      onClose();
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        // Adding twice creates a duplicate (guide 9.3): reload and let them check.
        void qc.invalidateQueries({ queryKey: clinicalKeys.historyAll(patientId) });
        setTopError(await lostWriteError(qc));
        return;
      }
      setTopError(serverFormError(err, setError, FIELDS));
    } finally {
      void qc.invalidateQueries({ queryKey: clinicalKeys.historyAll(patientId) });
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Add medical history entry"
      size="lg"
      dismissable={!isSubmitting}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Close without saving
          </Button>
          <Button variant="primary" type="submit" form="history-add" loading={isSubmitting}>
            Add entry
          </Button>
        </>
      }
    >
      <Box
        component="form"
        id="history-add"
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        sx={{ "& > :not(:last-child)": { mb: 2 } }}
      >
        <FormError error={topError} />
        <HistoryFields form={form} revising={false} today={today} />
      </Box>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- detail */

const FIELD_LABEL: Record<"title" | "details" | "severity" | "status" | "onset_date", string> = {
  title: "Title",
  details: "Details",
  severity: "Severity",
  status: "Status",
  onset_date: "Onset",
};

function show(field: keyof typeof FIELD_LABEL, v: HistoryVersion): string {
  const raw = v[field];
  if (raw === null || raw === "") return "not recorded";
  if (field === "severity") return severityLabel[raw as Severity];
  if (field === "status") return historyStatusLabel[v.status];
  return String(raw);
}

function describeChange(prev: HistoryVersion | undefined, v: HistoryVersion): string {
  if (!prev) return "Recorded";
  const changed = (Object.keys(FIELD_LABEL) as (keyof typeof FIELD_LABEL)[]).filter(
    (f) => (prev[f] ?? null) !== (v[f] ?? null),
  );
  if (changed.length === 0) return "No field changes";
  return changed
    .map((f) =>
      f === "details" ? "Details changed" : `${FIELD_LABEL[f]} changed from ${show(f, prev)} to ${show(f, v)}`,
    )
    .join("; ");
}

/** What the latest version of an entry says, after someone else's change. */
function NowSays({ version }: { version: HistoryVersion }) {
  return (
    <>
      <p>
        Version {version.version} was recorded by <Person person={version.recorded_by} /> at{" "}
        <DateTimeText iso={version.recorded_at} />. It now says:
      </p>
      <Box component="ul" sx={{ mt: 0.5, listStyle: "disc", pl: 2.5 }}>
        {(["title", "severity", "status", "onset_date"] as const).map((f) => (
          <li key={f}>
            {FIELD_LABEL[f]}: {show(f, version)}
          </li>
        ))}
        <li>Details: {version.details || "not recorded"}</li>
      </Box>
    </>
  );
}

function EntryDialog({ patientId, entryId, onClose }: { patientId: string; entryId: string; onClose: () => void }) {
  const { can } = useAuth();
  const { data: entry, error, refetch } = useHistoryEntry(patientId, entryId);
  const [mode, setMode] = useState<"view" | "revise">("view");
  const [withdrawing, setWithdrawing] = useState(false);
  /** The version on screen when they chose to withdraw: a newer one is shown before it goes too. */
  const [seen, setSeen] = useState<number | null>(null);
  const [newer, setNewer] = useState<HistoryVersion | null>(null);
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();

  const cur = entry?.current;
  const final = cur?.status === "entered_in_error";
  const canWrite = can("medical_history:write") && !!cur && !final;
  const versions = entry?.versions ?? (cur ? [cur] : []);

  const withdraw = async (reason: string) => {
    if (!entry) return;
    try {
      await reviseHistoryEntry(patientId, entry.id, {
        status: "entered_in_error",
        change_reason: reason,
        based_on_version: seen ?? entry.current.version,
      });
      toast.success("Entry withdrawn as entered in error");
    } catch (err) {
      if (!isApiError(err) || !(err.status === 409 || err.networkError)) throw err;
      const fresh = await fetchHistoryEntry(patientId, entry.id).catch(() => null);
      if (!fresh) throw err;
      if (fresh.current.status === "entered_in_error") {
        toast.success("Entry withdrawn as entered in error", { description: `Reason on record: ${fresh.current.change_reason ?? "none"}` });
        return;
      }
      if (fresh.current.version !== seen) {
        setNewer(fresh.current);
        setSeen(fresh.current.version);
      }
      throw err;
    } finally {
      void qc.invalidateQueries({ queryKey: clinicalKeys.historyAll(patientId) });
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={cur ? cur.title : "Medical history entry"}
      description={entry && cur ? `${historyCategoryLabel[entry.category]}, version ${cur.version}` : undefined}
      size="lg"
      dismissable={!busy}
      footer={
        mode === "view" ? (
          <>
            {canWrite && (
              <Button
                variant="quiet-danger"
                onClick={() => {
                  setSeen(cur?.version ?? null);
                  setNewer(null);
                  setWithdrawing(true);
                }}
              >
                Withdraw as entered in error
              </Button>
            )}
            {canWrite && (
              <Button variant="primary" onClick={() => setMode("revise")}>
                Revise entry
              </Button>
            )}
            <Button onClick={onClose}>Close</Button>
          </>
        ) : undefined
      }
    >
      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : !entry || !cur ? (
        <LoadingBlock />
      ) : mode === "revise" ? (
        <ReviseForm patientId={patientId} entry={entry} onBusy={setBusy} onDone={() => setMode("view")} />
      ) : (
        <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
          {final && (
            <Notice tone="caution" title="Withdrawn as entered in error">
              This entry was recorded by mistake. It is kept for the record and can&rsquo;t be changed.
            </Notice>
          )}
          <KeyValues
            items={[
              { label: "Severity", value: cur.severity ? <SeverityMark severity={cur.severity} /> : null },
              { label: "Status", value: <HistoryStatusMark status={cur.status} category={entry.category} /> },
              { label: "Onset", value: cur.onset_date ? <DayText day={cur.onset_date} long /> : null },
              { label: "Recorded first", value: <DateTimeText iso={entry.created_at} /> },
              {
                label: "Details",
                wide: true,
                value: cur.details ? (
                  <Box component="span" sx={{ whiteSpace: "pre-wrap" }}>
                    {cur.details}
                  </Box>
                ) : null,
              },
            ]}
          />
          <div>
            <Box component="h3" sx={{ mb: 0.5, fontSize: "0.95rem", lineHeight: "1.45rem", fontWeight: 500 }}>
              Versions
            </Box>
            <Table>
              <THead>
                <tr>
                  <TH>Version</TH>
                  <TH>What changed</TH>
                  <TH>Who and when</TH>
                </tr>
              </THead>
              <TBody>
                {versions.map((v, i) => (
                  <TR key={v.version}>
                    <TD sx={{ fontVariantNumeric: "tabular-nums" }}>{v.version}</TD>
                    <TD>
                      {describeChange(versions[i - 1], v)}
                      {v.change_reason && (
                        <Box
                          component="span"
                          sx={{ display: "block", fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}
                        >
                          Reason: {v.change_reason}
                        </Box>
                      )}
                    </TD>
                    <TD sx={{ color: "text.secondary" }}>
                      <Person person={v.recorded_by} />
                      <Box component="span" sx={{ display: "block", fontSize: "0.78rem", lineHeight: "1.1rem" }}>
                        <DateTimeText iso={v.recorded_at} />
                      </Box>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        </Box>
      )}

      {entry && (
        <ReasonDialog
          open={withdrawing}
          onOpenChange={setWithdrawing}
          title="Withdraw as entered in error"
          description="Use this only for an entry recorded by mistake. It stays in the record, struck out, and can't be changed afterwards."
          label="Why is it a mistake?"
          confirmLabel="Withdraw entry"
          onConfirm={withdraw}
        >
          {newer && (
            <Notice tone="caution" title="Someone changed it meanwhile">
              <NowSays version={newer} />
              <Box component="p" sx={{ mt: 0.5 }}>
                Withdraw it only if this version is a mistake too.
              </Box>
            </Notice>
          )}
        </ReasonDialog>
      )}
    </Dialog>
  );
}

/* ---------------------------------------------------------------- revise */

function ReviseForm({
  patientId,
  entry,
  onBusy,
  onDone,
}: {
  patientId: string;
  entry: HistoryEntry;
  onBusy: (b: boolean) => void;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const today = useHospitalToday();
  const [schema] = useState(() => makeSchema(today, true));
  // The version the user is editing on top of; moves forward after a 409 reload.
  const [baseline, setBaseline] = useState<HistoryVersion>(entry.current);
  const [topError, setTopError] = useState<unknown>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const form = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(schema),
    defaultValues: toForm(entry.current, entry.category),
  });
  const {
    handleSubmit,
    setError,
    formState: { isSubmitting },
  } = form;

  const onSubmit = async (v: FormOutput) => {
    setTopError(null);
    const original: Record<string, unknown> = {
      title: baseline.title,
      details: baseline.details,
      severity: baseline.severity,
      status: baseline.status,
      onset_date: baseline.onset_date,
    };
    const diff = changedFields<Record<string, unknown>>(original, {
      title: v.title,
      details: v.details,
      severity: v.severity,
      status: v.status,
      onset_date: v.onset_date,
    });
    if (Object.keys(diff).length === 0) {
      setTopError("Nothing has changed yet. Change a field, or go back without saving.");
      return;
    }
    const body: HistoryRevisionBody = {
      ...(diff as Partial<HistoryRevisionBody>),
      change_reason: v.change_reason ?? "",
      based_on_version: baseline.version,
    };
    onBusy(true);
    try {
      await reviseHistoryEntry(patientId, entry.id, body);
      toast.success("Entry revised");
      void qc.invalidateQueries({ queryKey: clinicalKeys.historyAll(patientId) });
      onDone();
    } catch (err) {
      if (isApiError(err) && (err.status === 409 || err.networkError)) {
        // Someone revised it meanwhile, or we can't tell whether ours went in: reload, compare, retry.
        void qc.invalidateQueries({ queryKey: clinicalKeys.historyAll(patientId) });
        try {
          const fresh = await qc.fetchQuery({
            queryKey: clinicalKeys.historyEntry(patientId, entry.id),
            queryFn: ({ signal }) => fetchHistoryEntry(patientId, entry.id, signal),
            staleTime: 0,
          });
          // Fields the user left alone follow the newer version. Otherwise the next save would
          // send their old values back and undo the other person's change.
          const before = toForm(baseline, entry.category);
          const now = toForm(fresh.current, entry.category);
          const mine = form.getValues();
          for (const f of VERSION_FIELDS) {
            if ((mine[f] ?? "").trim() === (before[f] ?? "").trim()) form.setValue(f, now[f]);
          }
          setBaseline(fresh.current);
          setConflict(err.detail);
        } catch (reloadErr) {
          setTopError(isApiError(reloadErr) ? reloadErr : err);
        }
        return;
      }
      setTopError(serverFormError(err, setError, FIELDS));
    } finally {
      onBusy(false);
    }
  };

  const baselineFinal = baseline.status === "entered_in_error";

  return (
    <Box component="form" onSubmit={handleSubmit(onSubmit)} noValidate sx={{ "& > :not(:last-child)": { mb: 2 } }}>
      <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
        Only the fields you change are saved, as version {baseline.version + 1}. The previous versions stay in the
        history.
      </Box>
      <FormError error={topError} />
      {conflict && (
        <Notice tone="caution" title={conflict}>
          <NowSays version={baseline} />
          <Box component="p" sx={{ mt: 0.5 }}>
            {baselineFinal
              ? "It has been withdrawn as entered in error, so it can't be revised."
              : "Your edits are still in the form, and the fields you hadn't changed now show this version. Check them, then save again."}
          </Box>
        </Notice>
      )}
      <HistoryFields form={form} revising today={today} />
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "flex-end",
          gap: 1,
          borderTop: 1,
          borderColor: "divider",
          pt: 1.5,
        }}
      >
        <Button variant="ghost" onClick={onDone} disabled={isSubmitting}>
          Go back without saving
        </Button>
        <Button variant="primary" type="submit" loading={isSubmitting} disabled={baselineFinal}>
          Save revision
        </Button>
      </Box>
    </Box>
  );
}
