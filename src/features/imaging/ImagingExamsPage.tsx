"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError, type ApiError } from "@/api/client";
import type { ImagingExam, ImagingModality } from "@/api/types";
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
  Input,
  LoadingBlock,
  MoneyText,
  Notice,
  PageHeader,
  SearchInput,
  Section,
  Select,
  StatusMark,
  Table,
  TBody,
  TD,
  TH,
  THead,
  Textarea,
  TR,
} from "@/components/ui";
import { imagingModalityLabel, options } from "@/lib/labels";
import { visuallyHidden } from "@/theme/visuallyHidden";
import { invalidateImagingExams, useImagingExams, useImagingServices } from "./api";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";

/** Kinds of exam that always use X-rays (backend `ALWAYS_RADIATION`). */
const ALWAYS_RADIATION: readonly ImagingModality[] = ["xray", "ct", "mammography", "fluoroscopy"];

/** The imaging exam catalogue (guide 3.16, `imaging:manage` to change it). */
export function ImagingExamsPage() {
  return (
    <Guard any={["imaging:manage", "imaging:perform", "imaging:report", "imaging:read", "imaging:order"]}>
      <Catalogue />
    </Guard>
  );
}

function Catalogue() {
  const { can } = useAuth();
  const manage = can("imaging:manage");
  const [inactive, setInactive] = useState(false);
  const [search, setSearch] = useState("");
  const exams = useImagingExams(inactive);
  const [editing, setEditing] = useState<ImagingExam | "new" | null>(null);
  const q = search.trim().toLowerCase();
  const rows = (exams.data ?? []).filter((e) => !q || e.code.toLowerCase().includes(q) || e.name.toLowerCase().includes(q));

  return (
    <>
      <PageHeader
        title="Imaging exams"
        description="What the imaging department does, what each costs, and how the patient prepares. The front desk reads the preparation to the patient when booking."
        actions={
          manage ? (
            <Button variant="primary" icon={<AddRounded sx={{ fontSize: 18 }} />} onClick={() => setEditing("new")}>
              Add exam
            </Button>
          ) : undefined
        }
      />
      <Box sx={{ display: "flex", gap: 2, alignItems: "center", flexWrap: "wrap", mb: 2 }}>
        <Box sx={{ width: { xs: "100%", sm: 320 } }}>
          <SearchInput value={search} onChange={setSearch} placeholder="Code or name" label="Search imaging exams" />
        </Box>
        <Checkbox checked={inactive} onChange={(e) => setInactive(e.target.checked)} label="Show exams no longer done" />
      </Box>
      <Section>
        {exams.error && !exams.data ? (
          <ErrorNotice error={exams.error} onRetry={() => exams.refetch()} />
        ) : !exams.data ? (
          <LoadingBlock label="Loading imaging exams" />
        ) : rows.length === 0 ? (
          <EmptyState title={q ? "No exams match" : "No imaging exams yet"}>
            {q ? "Try part of the code or the name." : "Add the price-list entry first, then the exam billed at it."}
          </EmptyState>
        ) : (
          <Table label="Imaging exams">
            <THead>
              <tr>
                <TH>Exam</TH>
                <TH>Kind</TH>
                <TH>Preparation</TH>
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
              {rows.map((e) => (
                <TR key={e.id} muted={!e.is_active}>
                  <TD>
                    <Box sx={{ fontWeight: 500 }}>{e.name}</Box>
                    <Box sx={{ typography: "body2", color: "text.secondary", fontFamily: "monospace" }}>{e.code}</Box>
                  </TD>
                  <TD>
                    <Box>{imagingModalityLabel[e.modality]}</Box>
                    <Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap", mt: 0.5 }}>
                      {e.uses_radiation && <StatusMark tone="caution">Radiation</StatusMark>}
                      {e.sided && <StatusMark tone="neutral">Left or right</StatusMark>}
                    </Box>
                  </TD>
                  <TD sx={{ maxWidth: 360, typography: "body2", color: e.preparation ? undefined : "text.secondary" }}>
                    {e.preparation ?? "None"}
                  </TD>
                  <TD align="right">
                    <MoneyText amount={e.service.price} />
                    {!e.service.is_active && <Box sx={{ typography: "caption", color: "text.secondary" }}>Price-list entry inactive</Box>}
                  </TD>
                  <TD>
                    <ActiveStatusMark active={e.is_active} />
                  </TD>
                  {manage && (
                    <TD sx={{ whiteSpace: "nowrap" }}>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(e)} aria-label={`Change ${e.name}`}>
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
      {editing && <ExamDialog exam={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

const fieldErrors = (error: unknown): Record<string, string> =>
  isApiError(error)
    ? Object.fromEntries((error as ApiError).fields.filter((f) => f.loc.length === 2).map((f) => [String(f.loc[1]), f.msg]))
    : {};

function ExamDialog({ exam, onClose }: { exam: ImagingExam | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const readsServices = can("services:read");
  const services = useImagingServices(readsServices);
  const allExams = useImagingExams(true);
  const [code, setCode] = useState(exam?.code ?? "");
  const [name, setName] = useState(exam?.name ?? "");
  const [modality, setModality] = useState<ImagingModality>(exam?.modality ?? "xray");
  const [sided, setSided] = useState(exam?.sided ?? false);
  const [radiation, setRadiation] = useState(exam?.uses_radiation ?? true);
  const [preparation, setPreparation] = useState(exam?.preparation ?? "");
  const [serviceId, setServiceId] = useState(exam?.service.id ?? "");
  const [active, setActive] = useState(exam?.is_active ?? true);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const alwaysRadiation = ALWAYS_RADIATION.includes(modality);

  // One exam per price-list entry: offer the imaging services no other exam bills at.
  const taken = new Set((allExams.data ?? []).filter((e) => e.id !== exam?.id).map((e) => e.service.id));
  const pickable = (services.data ?? []).filter((s) => !taken.has(s.id));

  const problems: Record<string, string | undefined> = {
    code: exam ? undefined : !/^[A-Z0-9][A-Z0-9-]{1,29}$/.test(code.trim().toUpperCase()) ? "2 to 30 letters, digits or dashes." : undefined,
    name: name.trim().length < 2 ? "At least 2 characters." : name.trim().length > 200 ? "At most 200 characters." : undefined,
    service_id: !serviceId ? "Choose the price-list entry it is billed at." : undefined,
    preparation: preparation.trim().length > 500 ? "At most 500 characters." : undefined,
  };
  const server = fieldErrors(error);
  const shown = (k: string) => (touched ? problems[k] : undefined) ?? server[k];

  const pickModality = (m: ImagingModality) => {
    setModality(m);
    if (ALWAYS_RADIATION.includes(m)) setRadiation(true);
  };

  const save = async () => {
    setTouched(true);
    if (Object.values(problems).some(Boolean)) return;
    const prep = preparation.trim() || null;
    setBusy(true);
    setError(null);
    try {
      if (exam) {
        const body: Record<string, unknown> = {};
        if (name.trim() !== exam.name) body.name = name.trim();
        if (modality !== exam.modality) body.modality = modality;
        if (sided !== exam.sided) body.sided = sided;
        if (radiation !== exam.uses_radiation) body.uses_radiation = radiation;
        if (prep !== exam.preparation) body.preparation = prep;
        if (serviceId !== exam.service.id) body.service_id = serviceId;
        if (active !== exam.is_active) body.is_active = active;
        if (Object.keys(body).length) await api.patch(`/imaging-exams/${exam.id}`, body);
      } else {
        await api.post("/imaging-exams", {
          code: code.trim().toUpperCase(),
          name: name.trim(),
          modality,
          sided,
          uses_radiation: radiation,
          preparation: prep,
          service_id: serviceId,
        });
      }
      void invalidateImagingExams(qc);
      toast.success(exam ? `${name.trim()} saved` : `${name.trim()} added`);
      onClose();
    } catch (err) {
      if (isApiError(err) && err.networkError && !exam) {
        // A second try would say the code is taken if the first got through: reload and check.
        void invalidateImagingExams(qc);
        setError(new Error("The connection dropped. Check the list before adding the exam again."));
      } else setError(err);
    } finally {
      setBusy(false);
    }
  };

  const serviceLabel = exam ? `${exam.service.code}${exam.service.is_active ? "" : " (inactive)"}` : "";

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      dismissable={!busy}
      confirmDiscard
      size="lg"
      title={exam ? `Change ${exam.name}` : "Add an imaging exam"}
      description="Exams are never deleted: stop offering one by marking it as no longer done. Orders keep the name the exam had."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={busy} disabled={!exam && !readsServices}>
            {exam ? "Save exam" : "Add exam"}
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { md: exam ? "2fr 1fr" : "1fr 2fr 1fr" } }}>
          {!exam && (
            <Field label="Code" htmlFor="img-code" required error={shown("code")} hint="Letters, digits, dashes.">
              <Input id="img-code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" sx={{ textTransform: "uppercase" }} />
            </Field>
          )}
          <Field label="Name" htmlFor="img-name" required error={shown("name")}>
            <Input id="img-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
          </Field>
          <Field label="Kind" htmlFor="img-modality" required>
            <Select id="img-modality" value={modality} onChange={(e) => pickModality(e.target.value as ImagingModality)}>
              {options(imagingModalityLabel).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
        </Box>
        <Box sx={{ display: "grid", gap: 1 }}>
          <Checkbox
            checked={radiation}
            onChange={(e) => setRadiation(e.target.checked)}
            disabled={alwaysRadiation}
            label="Uses radiation"
            hint={
              alwaysRadiation
                ? "An X-ray, CT, mammography or fluoroscopy exam always does."
                : "The radiographer asks about pregnancy before doing it for women of childbearing age."
            }
          />
          <Checkbox
            checked={sided}
            onChange={(e) => setSided(e.target.checked)}
            label="Of a paired part (left or right)"
            hint="Ordering it then needs a side; both sides are two exams on the order."
          />
        </Box>
        <Field label="How the patient prepares" htmlFor="img-prep" optional error={shown("preparation")} hint="Read to the patient when the exam is ordered, e.g. “Fast for 6 hours”.">
          <Textarea id="img-prep" rows={2} value={preparation} onChange={(e) => setPreparation(e.target.value)} />
        </Field>
        {readsServices ? (
          <Field
            label="Billed at"
            htmlFor="img-service"
            required
            error={shown("service_id")}
            hint="An active imaging entry on the price list that no other exam uses. Add it to the price list first."
          >
            <Select id="img-service" value={serviceId} onChange={(e) => setServiceId(e.target.value)} disabled={services.isPending}>
              <option value="">{services.isPending ? "Loading the price list…" : "Choose…"}</option>
              {pickable.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code}: {s.name} ({s.price})
                </option>
              ))}
              {exam && !pickable.some((s) => s.id === exam.service.id) && <option value={exam.service.id}>{serviceLabel}</option>}
            </Select>
          </Field>
        ) : exam ? (
          <Field label="Billed at" htmlFor="img-service-readonly" hint="Changing it needs access to the price list (services:read).">
            <Input id="img-service-readonly" value={serviceLabel} readOnly />
          </Field>
        ) : (
          <Notice tone="caution" title="You can't add an exam from this account">
            A new exam needs its price-list entry, and this account can&apos;t read the price list (services:read). Ask an
            administrator to add the exam, or to give you that permission.
          </Notice>
        )}
        {exam && (
          <Checkbox
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
            label="Still done here"
            hint="Untick to stop new orders of it. Orders already placed aren't affected."
          />
        )}
      </Box>
    </Dialog>
  );
}
