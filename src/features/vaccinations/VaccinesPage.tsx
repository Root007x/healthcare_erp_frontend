"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, isApiError, type ApiError } from "@/api/client";
import type { AgeStep, Sex, Vaccine, VaccinationSchedule } from "@/api/types";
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
  Notice,
  PageHeader,
  Section,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  Textarea,
  TR,
} from "@/components/ui";
import { ageStepLabel, options, sexLabel } from "@/lib/labels";
import { visuallyHidden } from "@/theme/visuallyHidden";
import { invalidateVaccinations, useVaccinationSchedules, useVaccines } from "./api";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";
import DeleteOutlineRounded from "@mui/icons-material/DeleteOutlineRounded";
import { toast } from "sonner";

/** The vaccine list and vaccination schedules (guide 3.2, `vaccines:manage`). */
export function VaccinesPage() {
  return (
    <Guard all={["vaccines:manage"]}>
      <Catalogue />
    </Guard>
  );
}

const fieldErrors = (error: unknown): Record<string, string> =>
  isApiError(error)
    ? Object.fromEntries((error as ApiError).fields.filter((f) => f.loc.length === 2).map((f) => [String(f.loc[1]), f.msg]))
    : {};

function Catalogue() {
  const [inactive, setInactive] = useState(false);
  const vaccines = useVaccines(inactive);
  const schedules = useVaccinationSchedules(inactive);
  const [editingVaccine, setEditingVaccine] = useState<Vaccine | "new" | null>(null);
  const [editingSchedule, setEditingSchedule] = useState<VaccinationSchedule | "new" | null>(null);
  const vaccineName = (id: string) => vaccines.data?.find((v) => v.id === id)?.name;

  return (
    <>
      <PageHeader
        title="Vaccines"
        description="The vaccines the hospital records and the schedules patients' charts are read against. Retire them rather than delete: doses given name them."
      />
      <Box sx={{ mb: 2 }}>
        <Checkbox checked={inactive} onChange={(e) => setInactive(e.target.checked)} label="Show retired vaccines and schedules" />
      </Box>
      <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
        <Section
          title="Schedules"
          description="Each schedule's doses are charted for the patients it applies to. Saving one replaces its whole dose list."
          actions={
            <Button variant="primary" icon={<AddRounded sx={{ fontSize: 18 }} />} onClick={() => setEditingSchedule("new")}>
              New schedule
            </Button>
          }
        >
          {schedules.error && !schedules.data ? (
            <ErrorNotice error={schedules.error} onRetry={() => schedules.refetch()} />
          ) : !schedules.data ? (
            <LoadingBlock label="Loading schedules" />
          ) : schedules.data.length === 0 ? (
            <EmptyState title="No schedules">Add the national schedule so charts show which doses are due.</EmptyState>
          ) : (
            <Table label="Schedules">
              <THead>
                <tr>
                  <TH>Name</TH>
                  <TH>For</TH>
                  <TH align="right">Doses</TH>
                  <TH>Status</TH>
                  <TH>
                    <Box component="span" sx={visuallyHidden}>
                      Actions
                    </Box>
                  </TH>
                </tr>
              </THead>
              <TBody>
                {schedules.data.map((s) => (
                  <TR key={s.id} muted={!s.is_active}>
                    <TD>
                      <Box sx={{ fontWeight: 500 }}>{s.name}</Box>
                      {s.description && <Box sx={{ typography: "body2", color: "text.secondary" }}>{s.description}</Box>}
                    </TD>
                    <TD>
                      {s.sex ? `${sexLabel[s.sex]} patients` : "Everyone"}
                      {s.until_age && s.until_age_unit ? `, under ${s.until_age} ${ageStepLabel[s.until_age_unit]}` : ", any age"}
                    </TD>
                    <TD align="right" sx={{ fontVariantNumeric: "tabular-nums" }}>
                      {s.doses.length}
                    </TD>
                    <TD>
                      <ActiveStatusMark active={s.is_active} />
                    </TD>
                    <TD sx={{ whiteSpace: "nowrap" }}>
                      <Button size="sm" variant="ghost" onClick={() => setEditingSchedule(s)} aria-label={`Change ${s.name}`}>
                        Change
                      </Button>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Section>

        <Section
          title="Vaccines"
          actions={
            <Button variant="secondary" icon={<AddRounded sx={{ fontSize: 18 }} />} onClick={() => setEditingVaccine("new")}>
              Add vaccine
            </Button>
          }
        >
          {vaccines.error && !vaccines.data ? (
            <ErrorNotice error={vaccines.error} onRetry={() => vaccines.refetch()} />
          ) : !vaccines.data ? (
            <LoadingBlock label="Loading vaccines" />
          ) : (
            <Table label="Vaccines">
              <THead>
                <tr>
                  <TH>Name</TH>
                  <TH>Description</TH>
                  <TH>Status</TH>
                  <TH>
                    <Box component="span" sx={visuallyHidden}>
                      Actions
                    </Box>
                  </TH>
                </tr>
              </THead>
              <TBody>
                {vaccines.data.map((v) => (
                  <TR key={v.id} muted={!v.is_active}>
                    <TD sx={{ fontWeight: 500 }}>{v.name}</TD>
                    <TD sx={{ color: "text.secondary" }}>{v.description}</TD>
                    <TD>
                      <ActiveStatusMark active={v.is_active} />
                    </TD>
                    <TD sx={{ whiteSpace: "nowrap" }}>
                      <Button size="sm" variant="ghost" onClick={() => setEditingVaccine(v)} aria-label={`Change ${v.name}`}>
                        Change
                      </Button>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Section>
      </Box>

      {editingVaccine && <VaccineDialog vaccine={editingVaccine === "new" ? null : editingVaccine} onClose={() => setEditingVaccine(null)} />}
      {editingSchedule && (
        <ScheduleDialog
          schedule={editingSchedule === "new" ? null : editingSchedule}
          vaccineName={vaccineName}
          onClose={() => setEditingSchedule(null)}
        />
      )}
    </>
  );
}

/* ------------------------------------------------------------- vaccine */

function VaccineDialog({ vaccine, onClose }: { vaccine: Vaccine | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(vaccine?.name ?? "");
  const [description, setDescription] = useState(vaccine?.description ?? "");
  const [active, setActive] = useState(vaccine?.is_active ?? true);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const problems: Record<string, string | undefined> = {
    name: name.trim().length < 2 ? "At least 2 characters." : name.trim().length > 100 ? "At most 100 characters." : undefined,
    description: description.trim().length > 500 ? "At most 500 characters." : undefined,
  };
  const server = fieldErrors(error);
  const shown = (k: string) => (touched ? problems[k] : undefined) ?? server[k];

  const save = async () => {
    setTouched(true);
    if (Object.values(problems).some(Boolean)) return;
    // Only what changed, so an unchanged name isn't checked again (PATCH).
    const body: Record<string, unknown> = {};
    if (!vaccine || name.trim() !== vaccine.name) body.name = name.trim();
    if (!vaccine || (description.trim() || null) !== vaccine.description) body.description = description.trim() || null;
    if (vaccine && active !== vaccine.is_active) body.is_active = active;
    setBusy(true);
    setError(null);
    try {
      if (vaccine) {
        if (Object.keys(body).length) await api.patch(`/vaccines/${vaccine.id}`, body);
      } else await api.post(`/vaccines`, body);
      void invalidateVaccinations(qc);
      toast.success(vaccine ? "Vaccine saved" : `${name.trim()} added`);
      onClose();
    } catch (err) {
      if (isApiError(err) && err.networkError && !vaccine) {
        // A second try would say the name is taken if the first got through: reload and check.
        void invalidateVaccinations(qc);
        setError(new Error("The connection dropped. Check the list before adding it again."));
      } else setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      dismissable={!busy}
      title={vaccine ? `Change ${vaccine.name}` : "Add a vaccine"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={busy}>
            {vaccine ? "Save" : "Add vaccine"}
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} />
        <Field label="Name" htmlFor="vaccine-name" required error={shown("name")}>
          <Input id="vaccine-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </Field>
        <Field label="Description" htmlFor="vaccine-description" optional error={shown("description")}>
          <Textarea id="vaccine-description" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        {vaccine && (
          <Checkbox
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
            label="Given here"
            hint="Retired, it can't be given or added to a schedule; doses from a patient's card can still be recorded."
          />
        )}
      </Box>
    </Dialog>
  );
}

/* ------------------------------------------------------------ schedule */

interface DoseRow {
  key: number;
  vaccineId: string;
  dose: string;
  age: string;
  unit: AgeStep;
  gap: string;
}

let rowKey = 0;
const emptyDose = (): DoseRow => ({ key: ++rowKey, vaccineId: "", dose: "1", age: "", unit: "weeks", gap: "" });

function ScheduleDialog({
  schedule,
  vaccineName,
  onClose,
}: {
  schedule: VaccinationSchedule | null;
  vaccineName: (id: string) => string | undefined;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const vaccines = useVaccines(true);
  const [name, setName] = useState(schedule?.name ?? "");
  const [description, setDescription] = useState(schedule?.description ?? "");
  const [sex, setSex] = useState<Sex | "">(schedule?.sex ?? "");
  const [untilAge, setUntilAge] = useState(schedule?.until_age ? String(schedule.until_age) : "");
  const [untilUnit, setUntilUnit] = useState<AgeStep>(schedule?.until_age_unit ?? "years");
  const [active, setActive] = useState(schedule?.is_active ?? true);
  const [doses, setDoses] = useState<DoseRow[]>(() =>
    schedule
      ? schedule.doses.map((d) => ({
          key: ++rowKey,
          vaccineId: d.vaccine.id,
          dose: String(d.dose_number),
          age: String(d.due_age),
          unit: d.due_age_unit,
          gap: d.min_days_after_previous ? String(d.min_days_after_previous) : "",
        }))
      : [emptyDose()],
  );
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const used = new Set(schedule?.doses.map((d) => d.vaccine.id));
  // A vaccine already on the schedule may have been retired since; new ones must be active.
  const pickable = (vaccines.data ?? []).filter((v) => v.is_active || used.has(v.id));

  const int = (s: string, min: number, max: number) => /^\d+$/.test(s) && Number(s) >= min && Number(s) <= max;
  const doseProblems = doses.map((d) => ({
    vaccine: d.vaccineId ? undefined : "Choose the vaccine.",
    dose: int(d.dose, 1, 20) ? undefined : "1 to 20.",
    age: int(d.age, 0, 1200) ? undefined : "0 to 1200.",
    gap: !d.gap || int(d.gap, 1, 3650) ? undefined : "1 to 3650 days, or empty.",
  }));
  const pairs = doses.map((d) => `${d.vaccineId}:${Number(d.dose)}`);
  const twice = pairs.find((p, i) => p !== ":0" && pairs.indexOf(p) !== i);
  const problems: Record<string, string | undefined> = {
    name: name.trim().length < 2 ? "At least 2 characters." : name.trim().length > 100 ? "At most 100 characters." : undefined,
    description: description.trim().length > 500 ? "At most 500 characters." : undefined,
    until_age: untilAge && !int(untilAge, 1, 1200) ? "1 to 1200, or empty for any age." : undefined,
    doses: doses.length === 0 ? "Add at least one dose." : twice ? "A vaccine's dose number appears twice." : undefined,
  };
  const invalid = Object.values(problems).some(Boolean) || doseProblems.some((p) => Object.values(p).some(Boolean));
  const server = fieldErrors(error);
  const shown = (k: string) => (touched ? problems[k] : undefined) ?? server[k];
  const infantWithoutLimit = !untilAge && doses.some((d) => d.unit === "weeks" || d.unit === "days");

  const setDose = (key: number, patch: Partial<DoseRow>) => setDoses((ds) => ds.map((d) => (d.key === key ? { ...d, ...patch } : d)));

  const save = async () => {
    setTouched(true);
    if (invalid) return;
    const body = {
      name: name.trim(),
      description: description.trim() || null,
      sex: sex || null,
      until_age: untilAge ? Number(untilAge) : null,
      until_age_unit: untilAge ? untilUnit : null,
      ...(schedule ? { is_active: active } : {}),
      // Every dose, every time: the server replaces the list.
      doses: doses.map((d) => ({
        vaccine_id: d.vaccineId,
        dose_number: Number(d.dose),
        due_age: Number(d.age),
        due_age_unit: d.unit,
        min_days_after_previous: d.gap ? Number(d.gap) : null,
      })),
    };
    setBusy(true);
    setError(null);
    try {
      if (schedule) await api.put(`/vaccination-schedules/${schedule.id}`, body);
      else await api.post(`/vaccination-schedules`, body);
      void invalidateVaccinations(qc);
      toast.success(schedule ? "Schedule saved" : `${body.name} added`);
      onClose();
    } catch (err) {
      if (isApiError(err) && err.networkError && !schedule) {
        void invalidateVaccinations(qc);
        setError(new Error("The connection dropped. Check the list before adding it again."));
      } else setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      dismissable={!busy}
      confirmDiscard
      size="xl"
      title={schedule ? `Change ${schedule.name}` : "New vaccination schedule"}
      description="Doses in the order a chart lists them. Doses already given stay on patients' records whatever changes here."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={busy}>
            {schedule ? "Save schedule" : "Add schedule"}
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} message={touched ? (problems.doses ?? null) : null} />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { md: "2fr 1fr" } }}>
          <Field label="Name" htmlFor="schedule-name" required error={shown("name")}>
            <Input id="schedule-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
          </Field>
          <Field label="Only for" htmlFor="schedule-sex" optional>
            <Select id="schedule-sex" value={sex} onChange={(e) => setSex(e.target.value as Sex | "")}>
              <option value="">Everyone</option>
              {options(sexLabel).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label} patients
                </option>
              ))}
            </Select>
          </Field>
        </Box>
        <Field label="Description" htmlFor="schedule-description" optional error={shown("description")}>
          <Input id="schedule-description" value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "1fr 1fr", maxWidth: "420px" }}>
          <Field label="Age limit" htmlFor="schedule-until" optional error={shown("until_age")} hint="Only patients younger than this.">
            <Input id="schedule-until" inputMode="numeric" value={untilAge} onChange={(e) => setUntilAge(e.target.value)} />
          </Field>
          <Field label="Unit" htmlFor="schedule-until-unit">
            <Select id="schedule-until-unit" value={untilUnit} onChange={(e) => setUntilUnit(e.target.value as AgeStep)} disabled={!untilAge}>
              {options(ageStepLabel).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
        </Box>
        {infantWithoutLimit && (
          <Notice tone="caution" title="An infant schedule needs an age limit">
            These doses are due weeks or days after birth. If this schedule is for infants, set an age limit (5 years
            is usual): without one, every adult&apos;s chart lists these doses as overdue.
          </Notice>
        )}

        <Box component="h3" sx={{ m: 0, typography: "subtitle2" }}>
          Doses
        </Box>
        <Table label="Doses">
          <THead>
            <tr>
              <TH>Vaccine</TH>
              <TH>Dose</TH>
              <TH>Due at age</TH>
              <TH>Unit</TH>
              <TH>At least days after the previous dose</TH>
              <TH>
                <Box component="span" sx={visuallyHidden}>
                  Remove
                </Box>
              </TH>
            </tr>
          </THead>
          <TBody>
            {doses.map((d, i) => {
              const p: Partial<(typeof doseProblems)[number]> = touched ? doseProblems[i] : {};
              const label = `row ${i + 1}`;
              return (
                <TR key={d.key}>
                  <TD sx={{ minWidth: "200px" }}>
                    <Select
                      aria-label={`Vaccine, ${label}`}
                      value={d.vaccineId}
                      onChange={(e) => setDose(d.key, { vaccineId: e.target.value })}
                      aria-invalid={!!p.vaccine}
                    >
                      <option value="">Choose…</option>
                      {pickable.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                          {v.is_active ? "" : " (retired)"}
                        </option>
                      ))}
                      {d.vaccineId && !pickable.some((v) => v.id === d.vaccineId) && (
                        <option value={d.vaccineId}>{vaccineName(d.vaccineId) ?? "Unknown vaccine"}</option>
                      )}
                    </Select>
                    {p.vaccine && <RowError>{p.vaccine}</RowError>}
                  </TD>
                  <TD sx={{ width: "80px" }}>
                    <Input aria-label={`Dose number, ${label}`} inputMode="numeric" value={d.dose} onChange={(e) => setDose(d.key, { dose: e.target.value })} aria-invalid={!!p.dose} />
                    {p.dose && <RowError>{p.dose}</RowError>}
                  </TD>
                  <TD sx={{ width: "100px" }}>
                    <Input aria-label={`Due at age, ${label}`} inputMode="numeric" value={d.age} onChange={(e) => setDose(d.key, { age: e.target.value })} aria-invalid={!!p.age} />
                    {p.age && <RowError>{p.age}</RowError>}
                  </TD>
                  <TD sx={{ width: "120px" }}>
                    <Select aria-label={`Unit, ${label}`} value={d.unit} onChange={(e) => setDose(d.key, { unit: e.target.value as AgeStep })}>
                      {options(ageStepLabel).map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </Select>
                  </TD>
                  <TD sx={{ width: "140px" }}>
                    <Input aria-label={`Days after the previous dose, ${label}`} inputMode="numeric" value={d.gap} onChange={(e) => setDose(d.key, { gap: e.target.value })} aria-invalid={!!p.gap} />
                    {p.gap && <RowError>{p.gap}</RowError>}
                  </TD>
                  <TD>
                    <IconButton label={`Remove ${label}`} onClick={() => setDoses((ds) => ds.filter((x) => x.key !== d.key))} disabled={doses.length === 1}>
                      <DeleteOutlineRounded sx={{ fontSize: 18 }} />
                    </IconButton>
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
        <Button variant="secondary" size="sm" icon={<AddRounded sx={{ fontSize: 16 }} />} onClick={() => setDoses((ds) => [...ds, emptyDose()])}>
          Add a dose
        </Button>
        {schedule && (
          <Checkbox
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
            label="In use"
            hint="Retired, it leaves every patient's chart."
          />
        )}
      </Box>
    </Dialog>
  );
}

function RowError({ children }: { children: string }) {
  return <Box sx={{ mt: 0.5, typography: "caption", color: "error.main" }}>{children}</Box>;
}
