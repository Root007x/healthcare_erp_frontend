"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, isApiError, type ApiError } from "@/api/client";
import type { LabAgeUnit, LabParameterInput, LabTest, ParameterKind, SampleType } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  ActiveStatusMark,
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  ErrorNotice,
  Field,
  FormError,
  IconButton,
  Input,
  LoadingBlock,
  MoneyText,
  Notice,
  PageHeader,
  SearchInput,
  Section,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { labAgeUnitLabel, options, parameterKindLabel, sampleTypeLabel } from "@/lib/labels";
import { visuallyHidden } from "@/theme/visuallyHidden";
import { invalidateLabTests, useLabServices, useLabTests } from "./api";
import { parameterReference, rangeWho } from "./shared";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";
import ArrowDownwardRounded from "@mui/icons-material/ArrowDownwardRounded";
import ArrowUpwardRounded from "@mui/icons-material/ArrowUpwardRounded";
import DeleteOutlineRounded from "@mui/icons-material/DeleteOutlineRounded";
import { toast } from "sonner";

/** The lab's test catalogue with reference ranges by sex and age (guide 3.0, `lab:manage`). */
export function LabTestsPage() {
  return (
    <Guard any={["lab:manage", "lab:process", "lab:read", "lab:order"]}>
      <Catalogue />
    </Guard>
  );
}

function Catalogue() {
  const { can } = useAuth();
  const manage = can("lab:manage");
  const [inactive, setInactive] = useState(false);
  const [search, setSearch] = useState("");
  const tests = useLabTests(inactive);
  const [editing, setEditing] = useState<LabTest | "new" | null>(null);
  const q = search.trim().toLowerCase();
  const rows = (tests.data ?? []).filter((t) => !q || t.code.toLowerCase().includes(q) || t.name.toLowerCase().includes(q));

  return (
    <>
      <PageHeader
        title="Lab tests"
        description="What the lab performs, the values each test reports and the reference ranges results are flagged against. Results already entered keep the ranges they were judged by."
        actions={
          manage ? (
            <Button variant="primary" icon={<AddRounded sx={{ fontSize: 18 }} />} onClick={() => setEditing("new")}>
              Add test
            </Button>
          ) : undefined
        }
      />
      <Box sx={{ display: "flex", gap: 2, alignItems: "center", flexWrap: "wrap", mb: 2 }}>
        <Box sx={{ width: { xs: "100%", sm: 320 } }}>
          <SearchInput value={search} onChange={setSearch} placeholder="Code or name" label="Search lab tests" />
        </Box>
        <Checkbox checked={inactive} onChange={(e) => setInactive(e.target.checked)} label="Show tests no longer done" />
      </Box>
      <Section>
        {tests.error && !tests.data ? (
          <ErrorNotice error={tests.error} onRetry={() => tests.refetch()} />
        ) : !tests.data ? (
          <LoadingBlock label="Loading lab tests" />
        ) : rows.length === 0 ? (
          <EmptyState title={q ? "No tests match" : "No lab tests yet"}>
            {q ? "Try part of the code or the name." : "Add the price-list entry first, then the test billed at it."}
          </EmptyState>
        ) : (
          <Table label="Lab tests">
            <THead>
              <tr>
                <TH>Test</TH>
                <TH>Sample</TH>
                <TH>Reports</TH>
                <TH align="right">Price</TH>
                <TH>Status</TH>
                {manage && (
                  <TH>
                    <Box component="span" sx={visuallyHidden}>
                      Actions
                    </Box>
                  </TH>
                )}
              </tr>
            </THead>
            <TBody>
              {rows.map((t) => (
                <TR key={t.id} muted={!t.is_active}>
                  <TD>
                    <Box sx={{ fontWeight: 500 }}>{t.name}</Box>
                    <Box sx={{ typography: "body2", color: "text.secondary", fontFamily: "monospace" }}>{t.code}</Box>
                  </TD>
                  <TD>{sampleTypeLabel[t.sample_type]}</TD>
                  <TD sx={{ maxWidth: 420 }}>
                    <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none" }}>
                      {t.parameters.map((p) => (
                        <Box component="li" key={p.id} sx={{ typography: "body2" }}>
                          {p.name}
                          <Box component="span" sx={{ color: "text.secondary" }}>
                            {" "}
                            · {parameterReference(p)}
                            {p.unit ? ` ${p.unit}` : ""}
                            {p.ranges.length > 0 && ` · ${p.ranges.length} range${p.ranges.length === 1 ? "" : "s"} by sex or age`}
                          </Box>
                        </Box>
                      ))}
                    </Box>
                  </TD>
                  <TD align="right">
                    <MoneyText amount={t.service.price} />
                    {!t.service.is_active && <Box sx={{ typography: "caption", color: "warning.main" }}>Price-list entry inactive</Box>}
                  </TD>
                  <TD>
                    <ActiveStatusMark active={t.is_active} />
                  </TD>
                  {manage && (
                    <TD sx={{ whiteSpace: "nowrap" }}>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(t)} aria-label={`Change ${t.name}`}>
                        Change
                      </Button>
                    </TD>
                  )}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Section>
      {editing && <LabTestDialog test={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

/* ---------------------------------------------------------------- dialog */

interface RangeDraft {
  key: number;
  sex: "" | "male" | "female";
  unit: LabAgeUnit;
  from: string;
  to: string;
  low: string;
  high: string;
  text: string;
}

interface ParamDraft {
  key: number;
  name: string;
  unit: string;
  kind: ParameterKind;
  low: string;
  high: string;
  text: string;
  ranges: RangeDraft[];
}

let draftKey = 0;
const emptyRange = (): RangeDraft => ({ key: ++draftKey, sex: "", unit: "years", from: "0", to: "", low: "", high: "", text: "" });
const emptyParam = (): ParamDraft => ({ key: ++draftKey, name: "", unit: "", kind: "numeric", low: "", high: "", text: "", ranges: [] });
const str = (n: number | null) => (n == null ? "" : String(n));

function draftsOf(test: LabTest | null): ParamDraft[] {
  if (!test) return [emptyParam()];
  return test.parameters.map((p) => ({
    key: ++draftKey,
    name: p.name,
    unit: p.unit ?? "",
    kind: p.kind,
    low: str(p.reference_low),
    high: str(p.reference_high),
    text: p.reference_text ?? "",
    ranges: p.ranges.map((r) => ({
      key: ++draftKey,
      sex: r.sex ?? "",
      unit: r.age_unit,
      from: String(r.age_from),
      to: str(r.age_to),
      low: str(r.reference_low),
      high: str(r.reference_high),
      text: r.reference_text ?? "",
    })),
  }));
}

/** What the API takes; limits as decimal strings. Comparing two of these tells whether anything changed. */
function bodyOf(params: ParamDraft[]): LabParameterInput[] {
  return params.map((p) => ({
    name: p.name.trim(),
    unit: p.unit.trim() || null,
    kind: p.kind,
    reference_low: p.kind === "numeric" && p.low.trim() ? p.low.trim() : null,
    reference_high: p.kind === "numeric" && p.high.trim() ? p.high.trim() : null,
    reference_text: p.text.trim() || null,
    ranges:
      p.kind === "numeric"
        ? p.ranges.map((r) => ({
            sex: r.sex || null,
            age_unit: r.unit,
            age_from: Number(r.from || "0"),
            age_to: r.to.trim() ? Number(r.to) : null,
            reference_low: r.low.trim() || null,
            reference_high: r.high.trim() || null,
            reference_text: r.text.trim() || null,
          }))
        : [],
  }));
}

const LIMIT = /^-?\d{1,10}(\.\d{1,4})?$/;
const AGE = /^\d{1,5}$/;
const limitProblem = (s: string) => (!s.trim() || LIMIT.test(s.trim()) ? undefined : "A number, up to 4 decimals.");

function paramProblems(p: ParamDraft) {
  const low = p.low.trim() && LIMIT.test(p.low.trim()) ? Number(p.low) : null;
  const high = p.high.trim() && LIMIT.test(p.high.trim()) ? Number(p.high) : null;
  return {
    name: !p.name.trim() ? "Name it." : p.name.trim().length > 100 ? "At most 100 characters." : undefined,
    unit: p.unit.trim().length > 30 ? "At most 30 characters." : undefined,
    low: limitProblem(p.low),
    high: limitProblem(p.high) ?? (low != null && high != null && low > high ? "Below the low limit." : undefined),
    text: p.text.trim().length > 100 ? "At most 100 characters." : undefined,
    ranges: p.ranges.map((r) => {
      const rl = r.low.trim() && LIMIT.test(r.low.trim()) ? Number(r.low) : null;
      const rh = r.high.trim() && LIMIT.test(r.high.trim()) ? Number(r.high) : null;
      const from = AGE.test(r.from.trim() || "0") ? Number(r.from || "0") : null;
      return {
        from: from == null || from > 36500 ? "0 to 36500." : undefined,
        to: !r.to.trim()
          ? undefined
          : !AGE.test(r.to.trim()) || Number(r.to) < 1 || Number(r.to) > 36500
            ? "1 to 36500, or empty."
            : from != null && Number(r.to) <= from
              ? "Above the start."
              : undefined,
        low: limitProblem(r.low) ?? (!r.low.trim() && !r.high.trim() ? "A low or high limit." : undefined),
        high: limitProblem(r.high) ?? (rl != null && rh != null && rl > rh ? "Below the low limit." : undefined),
        text: r.text.trim().length > 100 ? "At most 100 characters." : undefined,
      };
    }),
  };
}

const fieldErrors = (error: unknown): Record<string, string> =>
  isApiError(error)
    ? Object.fromEntries((error as ApiError).fields.filter((f) => f.loc.length === 2).map((f) => [String(f.loc[1]), f.msg]))
    : {};

function LabTestDialog({ test, onClose }: { test: LabTest | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const readsServices = can("services:read");
  const services = useLabServices(readsServices);
  const allTests = useLabTests(true);
  const [code, setCode] = useState(test?.code ?? "");
  const [name, setName] = useState(test?.name ?? "");
  const [sample, setSample] = useState<SampleType>(test?.sample_type ?? "blood");
  const [serviceId, setServiceId] = useState(test?.service.id ?? "");
  const [active, setActive] = useState(test?.is_active ?? true);
  const [params, setParams] = useState<ParamDraft[]>(() => draftsOf(test));
  const [original] = useState(() => JSON.stringify(bodyOf(draftsOf(test))));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  // One test per price-list entry: offer the laboratory services no other test bills at.
  const taken = new Set((allTests.data ?? []).filter((t) => t.id !== test?.id).map((t) => t.service.id));
  const pickable = (services.data ?? []).filter((s) => !taken.has(s.id));

  const names = params.map((p) => p.name.trim().toLowerCase()).filter(Boolean);
  const each = params.map(paramProblems);
  const problems: Record<string, string | undefined> = {
    code: test ? undefined : !/^[A-Z0-9][A-Z0-9-]{1,29}$/.test(code.trim().toUpperCase()) ? "2 to 30 letters, digits or dashes." : undefined,
    name: name.trim().length < 2 ? "At least 2 characters." : name.trim().length > 200 ? "At most 200 characters." : undefined,
    service_id: !serviceId ? "Choose the price-list entry it is billed at." : undefined,
    parameters:
      params.length === 0
        ? "Add at least one value the test reports."
        : new Set(names).size !== names.length
          ? "Two values have the same name."
          : undefined,
  };
  const invalid =
    Object.values(problems).some(Boolean) ||
    each.some((p) => [p.name, p.unit, p.low, p.high, p.text].some(Boolean) || p.ranges.some((r) => Object.values(r).some(Boolean)));
  const server = fieldErrors(error);
  const shown = (k: string) => (touched ? problems[k] : undefined) ?? server[k];

  const setParam = (key: number, patch: Partial<ParamDraft>) => setParams((ps) => ps.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  const setRange = (pk: number, rk: number, patch: Partial<RangeDraft>) =>
    setParams((ps) => ps.map((p) => (p.key === pk ? { ...p, ranges: p.ranges.map((r) => (r.key === rk ? { ...r, ...patch } : r)) } : p)));
  const move = <T,>(list: T[], i: number, by: -1 | 1) => {
    const next = [...list];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    return next;
  };

  const save = async () => {
    setTouched(true);
    if (invalid) return;
    const parameters = bodyOf(params);
    setBusy(true);
    setError(null);
    try {
      if (test) {
        // Only what changed: `parameters` replaces the whole list, so send it only when edited.
        const body: Record<string, unknown> = {};
        if (name.trim() !== test.name) body.name = name.trim();
        if (sample !== test.sample_type) body.sample_type = sample;
        if (serviceId !== test.service.id) body.service_id = serviceId;
        if (JSON.stringify(parameters) !== original) body.parameters = parameters;
        if (active !== test.is_active) body.is_active = active;
        if (Object.keys(body).length) await api.patch(`/lab-tests/${test.id}`, body);
      } else {
        await api.post("/lab-tests", { code: code.trim().toUpperCase(), name: name.trim(), sample_type: sample, service_id: serviceId, parameters });
      }
      void invalidateLabTests(qc);
      toast.success(test ? `${name.trim()} saved` : `${name.trim()} added`);
      onClose();
    } catch (err) {
      if (isApiError(err) && err.networkError && !test) {
        // A second try would say the code is taken if the first got through: reload and check.
        void invalidateLabTests(qc);
        setError(new Error("The connection dropped. Check the list before adding the test again."));
      } else setError(err);
    } finally {
      setBusy(false);
    }
  };

  const serviceLabel = test ? `${test.service.code}${test.service.is_active ? "" : " (inactive)"}` : "";

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      dismissable={!busy}
      confirmDiscard
      size="xl"
      title={test ? `Change ${test.name}` : "Add a lab test"}
      description="The values it reports, in report order. Changing them never changes results already entered."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={busy} disabled={!test && !readsServices}>
            {test ? "Save test" : "Add test"}
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} message={touched ? (problems.parameters ?? null) : null} />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { md: test ? "2fr 1fr" : "1fr 2fr 1fr" } }}>
          {!test && (
            <Field label="Code" htmlFor="lab-code" required error={shown("code")} hint="Letters, digits, dashes.">
              <Input id="lab-code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" sx={{ textTransform: "uppercase" }} />
            </Field>
          )}
          <Field label="Name" htmlFor="lab-name" required error={shown("name")}>
            <Input id="lab-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
          </Field>
          <Field label="Sample" htmlFor="lab-sample" required>
            <Select id="lab-sample" value={sample} onChange={(e) => setSample(e.target.value as SampleType)}>
              {options(sampleTypeLabel).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
        </Box>
        {readsServices ? (
          <Field
            label="Billed at"
            htmlFor="lab-service"
            required
            error={shown("service_id")}
            hint="An active laboratory entry on the price list that no other test uses. Add it to the price list first."
          >
            <Select id="lab-service" value={serviceId} onChange={(e) => setServiceId(e.target.value)} disabled={services.isPending}>
              <option value="">{services.isPending ? "Loading the price list…" : "Choose…"}</option>
              {pickable.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code}: {s.name} ({s.price})
                </option>
              ))}
              {test && !pickable.some((s) => s.id === test.service.id) && <option value={test.service.id}>{serviceLabel}</option>}
            </Select>
          </Field>
        ) : test ? (
          <Field label="Billed at" htmlFor="lab-service-readonly" hint="Changing it needs access to the price list (services:read).">
            <Input id="lab-service-readonly" value={serviceLabel} readOnly />
          </Field>
        ) : (
          <Notice tone="caution" title="You can't add a test from this account">
            A new test needs its price-list entry, and this account can&apos;t read the price list (services:read). Ask an
            administrator to add the test, or to give you that permission.
          </Notice>
        )}

        <Box component="h3" sx={{ m: 0, typography: "subtitle2" }}>
          Values reported
        </Box>
        {params.map((p, i) => {
          const pp: Partial<ReturnType<typeof paramProblems>> = touched ? each[i] : {};
          const label = p.name.trim() || `value ${i + 1}`;
          return (
            <Box key={p.key} component="fieldset" sx={{ m: 0, border: 1, borderColor: "divider", borderRadius: 2, p: 2 }}>
              <Box component="legend" sx={visuallyHidden}>
                {label}
              </Box>
              <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { md: "2fr 1fr 1fr auto" }, alignItems: "start" }}>
                <Field label="Name" htmlFor={`p-name-${p.key}`} required error={pp.name}>
                  <Input id={`p-name-${p.key}`} value={p.name} onChange={(e) => setParam(p.key, { name: e.target.value })} />
                </Field>
                <Field label="Unit" htmlFor={`p-unit-${p.key}`} optional error={pp.unit}>
                  <Input id={`p-unit-${p.key}`} value={p.unit} onChange={(e) => setParam(p.key, { unit: e.target.value })} placeholder="g/dL" />
                </Field>
                <Field label="Kind" htmlFor={`p-kind-${p.key}`}>
                  <Select id={`p-kind-${p.key}`} value={p.kind} onChange={(e) => setParam(p.key, { kind: e.target.value as ParameterKind })}>
                    {options(parameterKindLabel).map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Box sx={{ display: "flex", gap: 0.5, pt: { md: 3.25 } }}>
                  <IconButton label={`Move ${label} up`} disabled={i === 0} onClick={() => setParams((ps) => move(ps, i, -1))}>
                    <ArrowUpwardRounded sx={{ fontSize: 18 }} />
                  </IconButton>
                  <IconButton label={`Move ${label} down`} disabled={i === params.length - 1} onClick={() => setParams((ps) => move(ps, i, 1))}>
                    <ArrowDownwardRounded sx={{ fontSize: 18 }} />
                  </IconButton>
                  <IconButton label={`Remove ${label}`} disabled={params.length === 1} onClick={() => setParams((ps) => ps.filter((x) => x.key !== p.key))}>
                    <DeleteOutlineRounded sx={{ fontSize: 18 }} />
                  </IconButton>
                </Box>
              </Box>
              <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { md: p.kind === "numeric" ? "1fr 1fr 2fr" : "1fr" }, mt: 1.5 }}>
                {p.kind === "numeric" && (
                  <>
                    <Field label="Low limit" htmlFor={`p-low-${p.key}`} optional error={pp.low}>
                      <Input id={`p-low-${p.key}`} inputMode="decimal" value={p.low} onChange={(e) => setParam(p.key, { low: e.target.value })} />
                    </Field>
                    <Field label="High limit" htmlFor={`p-high-${p.key}`} optional error={pp.high}>
                      <Input id={`p-high-${p.key}`} inputMode="decimal" value={p.high} onChange={(e) => setParam(p.key, { high: e.target.value })} />
                    </Field>
                  </>
                )}
                <Field
                  label="Reference as text"
                  htmlFor={`p-text-${p.key}`}
                  optional
                  error={pp.text}
                  hint={p.kind === "numeric" ? "Shown instead of the limits, e.g. “Male 13–17”." : "E.g. “Negative”, “Pale yellow”."}
                >
                  <Input id={`p-text-${p.key}`} value={p.text} onChange={(e) => setParam(p.key, { text: e.target.value })} />
                </Field>
              </Box>
              {p.kind === "numeric" && (
                <RangesEditor
                  param={p}
                  problems={pp.ranges}
                  onChange={(rk, patch) => setRange(p.key, rk, patch)}
                  onSet={(ranges) => setParam(p.key, { ranges })}
                  move={move}
                />
              )}
            </Box>
          );
        })}
        <Button variant="secondary" size="sm" icon={<AddRounded sx={{ fontSize: 16 }} />} onClick={() => setParams((ps) => [...ps, emptyParam()])} disabled={params.length >= 60}>
          Add a value
        </Button>
        {test && (
          <Checkbox
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
            label="Done here"
            hint="Off, it can't be ordered; orders already placed carry on."
          />
        )}
      </Box>
    </Dialog>
  );
}

function RangesEditor({
  param,
  problems,
  onChange,
  onSet,
  move,
}: {
  param: ParamDraft;
  problems: ReturnType<typeof paramProblems>["ranges"] | undefined;
  onChange: (rangeKey: number, patch: Partial<RangeDraft>) => void;
  onSet: (ranges: RangeDraft[]) => void;
  move: <T>(list: T[], i: number, by: -1 | 1) => T[];
}) {
  const ranges = param.ranges;
  const name = param.name.trim() || "this value";
  return (
    <Box sx={{ mt: 2 }}>
      <Box sx={{ typography: "body2", fontWeight: 500 }}>Ranges by sex or age</Box>
      <Box sx={{ typography: "body2", color: "text.secondary", mb: 1 }}>
        The first range that fits the patient on the sample&apos;s day applies, so put the most specific first. With none
        fitting, the limits above apply. A range by age needs the patient&apos;s date of birth.
      </Box>
      {ranges.length > 0 && (
        <Table label={`Ranges for ${name}`}>
          <THead>
            <tr>
              <TH>Order</TH>
              <TH>Sex</TH>
              <TH>Age from</TH>
              <TH>Under</TH>
              <TH>Counted in</TH>
              <TH>Low</TH>
              <TH>High</TH>
              <TH>As text</TH>
              <TH>
                <Box component="span" sx={visuallyHidden}>
                  Actions
                </Box>
              </TH>
            </tr>
          </THead>
          <TBody>
            {ranges.map((r, i) => {
              const rp: Partial<NonNullable<typeof problems>[number]> = problems?.[i] ?? {};
              const label = `range ${i + 1} of ${name}`;
              const who = rangeWho({
                sex: r.sex || null,
                age_unit: r.unit,
                age_from: Number(r.from || 0) || 0,
                age_to: r.to ? Number(r.to) || null : null,
                reference_low: null,
                reference_high: null,
                reference_text: null,
              });
              return (
                <TR key={r.key}>
                  <TD sx={{ whiteSpace: "nowrap", color: "text.secondary" }} title={who}>
                    {i + 1}
                  </TD>
                  <TD sx={{ minWidth: 128 }}>
                    <Select aria-label={`Sex, ${label}`} value={r.sex} onChange={(e) => onChange(r.key, { sex: e.target.value as RangeDraft["sex"] })}>
                      <option value="">Either</option>
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                    </Select>
                  </TD>
                  <TD sx={{ width: 90 }}>
                    <Input aria-label={`Age from, ${label}`} inputMode="numeric" value={r.from} onChange={(e) => onChange(r.key, { from: e.target.value })} aria-invalid={!!rp.from} />
                    {rp.from && <RowError>{rp.from}</RowError>}
                  </TD>
                  <TD sx={{ width: 100 }}>
                    <Input aria-label={`Under age, ${label}`} inputMode="numeric" value={r.to} onChange={(e) => onChange(r.key, { to: e.target.value })} aria-invalid={!!rp.to} placeholder="Any" />
                    {rp.to && <RowError>{rp.to}</RowError>}
                  </TD>
                  <TD sx={{ minWidth: 110 }}>
                    <Select aria-label={`Age counted in, ${label}`} value={r.unit} onChange={(e) => onChange(r.key, { unit: e.target.value as LabAgeUnit })}>
                      {options(labAgeUnitLabel).map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </Select>
                  </TD>
                  <TD sx={{ width: 100 }}>
                    <Input aria-label={`Low limit, ${label}`} inputMode="decimal" value={r.low} onChange={(e) => onChange(r.key, { low: e.target.value })} aria-invalid={!!rp.low} />
                    {rp.low && <RowError>{rp.low}</RowError>}
                  </TD>
                  <TD sx={{ width: 100 }}>
                    <Input aria-label={`High limit, ${label}`} inputMode="decimal" value={r.high} onChange={(e) => onChange(r.key, { high: e.target.value })} aria-invalid={!!rp.high} />
                    {rp.high && <RowError>{rp.high}</RowError>}
                  </TD>
                  <TD sx={{ minWidth: 140 }}>
                    <Input aria-label={`Reference as text, ${label}`} value={r.text} onChange={(e) => onChange(r.key, { text: e.target.value })} aria-invalid={!!rp.text} />
                    {rp.text && <RowError>{rp.text}</RowError>}
                  </TD>
                  <TD sx={{ whiteSpace: "nowrap" }}>
                    <IconButton label={`Move ${label} up`} disabled={i === 0} onClick={() => onSet(move(ranges, i, -1))}>
                      <ArrowUpwardRounded sx={{ fontSize: 18 }} />
                    </IconButton>
                    <IconButton label={`Move ${label} down`} disabled={i === ranges.length - 1} onClick={() => onSet(move(ranges, i, 1))}>
                      <ArrowDownwardRounded sx={{ fontSize: 18 }} />
                    </IconButton>
                    <IconButton label={`Remove ${label}`} onClick={() => onSet(ranges.filter((x) => x.key !== r.key))}>
                      <DeleteOutlineRounded sx={{ fontSize: 18 }} />
                    </IconButton>
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
      <Button
        variant="ghost"
        size="sm"
        icon={<AddRounded sx={{ fontSize: 16 }} />}
        onClick={() => onSet([...ranges, emptyRange()])}
        disabled={ranges.length >= 20}
        sx={{ mt: 1 }}
      >
        Add a range
      </Button>
    </Box>
  );
}

function RowError({ children }: { children: string }) {
  return <Box sx={{ mt: 0.5, typography: "caption", color: "error.main" }}>{children}</Box>;
}
