"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { BodySide, ImagingExam, ImagingOrder, ImagingPriority } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  Checkbox,
  Dialog,
  ErrorNotice,
  Field,
  FormError,
  Input,
  LoadingBlock,
  MoneyText,
  Notice,
  SearchInput,
  Select,
  StatusMark,
  Textarea,
} from "@/components/ui";
import { fromCents, toCents } from "@/lib/money";
import { imagingModalityLabel, options, priorityLabel } from "@/lib/labels";
import { invalidateImaging, useImagingExams } from "./api";
import { examLabel } from "./shared";
import Box from "@mui/material/Box";

export type ImagingOrderTarget =
  /** A doctor's order from their own consultation. */
  | { kind: "consultation"; consultationId: string }
  /** Any doctor's order for a patient in hospital (guide 3.15). */
  | { kind: "admission"; admissionId: string }
  /** The front desk, from an outside doctor's paper (`referred_by`). */
  | { kind: "patient" };

const MAX_EXAMS = 10;

interface Picked {
  exam: ImagingExam;
  side: BodySide | null;
}
const keyOf = (examId: string, side: BodySide | null) => `${examId}/${side ?? ""}`;

/**
 * Order imaging exams (guide 3.16 step 1): from a consultation by its doctor, or at the
 * front desk for an outside doctor's request. A sided exam is ordered by side (both
 * sides are two exams). The preparation of the chosen exams is shown so it can be read
 * to the patient. Placing an order creates it, so a lost connection is never resent.
 */
export function OrderExamsDialog({
  target,
  patientId,
  patientName,
  onClose,
  onLost,
}: {
  target: ImagingOrderTarget;
  patientId: string;
  patientName: string;
  onClose: () => void;
  onLost: () => void;
}) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const exams = useImagingExams(false);
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<Picked[]>([]);
  const [priority, setPriority] = useState<ImagingPriority>("routine");
  const [info, setInfo] = useState("");
  const [referredBy, setReferredBy] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const referred = target.kind === "patient";

  const q = search.trim().toLowerCase();
  const listed = (exams.data ?? []).filter((e) => !q || e.name.toLowerCase().includes(q) || e.code.toLowerCase().includes(q));
  const total = picked.reduce((sum, p) => sum + toCents(p.exam.service.price), 0n);
  const isPicked = (examId: string, side: BodySide | null) => picked.some((p) => keyOf(p.exam.id, p.side) === keyOf(examId, side));
  const toggle = (exam: ImagingExam, side: BodySide | null, on: boolean) =>
    setPicked((list) => (on ? [...list, { exam, side }] : list.filter((p) => keyOf(p.exam.id, p.side) !== keyOf(exam.id, side))));
  const preparations = [...new Map(picked.filter((p) => p.exam.preparation).map((p) => [p.exam.id, p.exam])).values()];

  const problems = {
    exams: picked.length === 0 ? "Choose at least one exam." : picked.length > MAX_EXAMS ? `At most ${MAX_EXAMS} exams on one order.` : undefined,
    info: info.trim().length > 500 ? "At most 500 characters." : undefined,
    referredBy: !referred
      ? undefined
      : referredBy.trim().length < 2
        ? "Name the doctor (and clinic) on the paper."
        : referredBy.trim().length > 200
          ? "At most 200 characters."
          : undefined,
  };

  const submit = async () => {
    setTouched(true);
    if (Object.values(problems).some(Boolean)) return;
    const body = {
      exams: picked.map((p) => (p.side ? { exam_id: p.exam.id, side: p.side } : { exam_id: p.exam.id })),
      priority,
      clinical_info: info.trim() || null,
      ...(referred ? { referred_by: referredBy.trim() } : {}),
    };
    const path =
      target.kind === "consultation"
        ? `/consultations/${target.consultationId}/imaging-orders`
        : target.kind === "admission"
          ? `/admissions/${target.admissionId}/imaging-orders`
          : `/patients/${patientId}/imaging-orders`;
    setBusy(true);
    setError(null);
    try {
      const order = await api.post<ImagingOrder>(path, body);
      void invalidateImaging(qc, patientId);
      toast.success(`${order.number} ordered`, {
        description: can("billing:collect") ? "Bill it so the exams can be done." : "The front desk bills it; then imaging does the exams.",
      });
      onClose();
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        // Placing it again could order every exam twice: reload and let the user check.
        void invalidateImaging(qc, patientId);
        onLost();
        onClose();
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
      confirmDiscard={picked.length > 0}
      size="lg"
      title={referred ? `Order imaging for ${patientName}` : "Order imaging"}
      description={
        referred
          ? "From an outside doctor's request. Exams a doctor here asks for are ordered from the consultation or the hospital stay."
          : `For ${patientName}. The front desk bills the order, then imaging does the exams.`
      }
      footer={
        <>
          <Box sx={{ mr: "auto", typography: "body2", color: "text.secondary" }}>
            {picked.length} exam{picked.length === 1 ? "" : "s"}
            {picked.length > 0 && (
              <>
                {" · "}
                <MoneyText amount={fromCents(total)} /> at today&apos;s prices
              </>
            )}
          </Box>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={busy}>
            Order exams
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} message={touched ? (problems.exams ?? null) : null} />
        {referred && (
          <Field label="Asked for by" htmlFor="img-referred-by" required error={touched ? problems.referredBy : undefined} hint="The doctor and clinic on the paper.">
            <Input id="img-referred-by" value={referredBy} onChange={(e) => setReferredBy(e.target.value)} placeholder="Dr A. Haque, Green Life Clinic" autoComplete="off" />
          </Field>
        )}
        <Box>
          <Box sx={{ typography: "subtitle2", mb: 1 }}>Exams</Box>
          <SearchInput value={search} onChange={setSearch} label="Find an exam" placeholder="Code or name" />
          {exams.error && !exams.data ? (
            <ErrorNotice compact sx={{ mt: 1 }} error={exams.error} onRetry={() => exams.refetch()} />
          ) : !exams.data ? (
            <LoadingBlock label="Loading imaging exams" sx={{ py: 3 }} />
          ) : (
            <Box
              role="group"
              aria-label="Exams to order"
              sx={{ mt: 1, maxHeight: 300, overflowY: "auto", border: 1, borderColor: "divider", borderRadius: 1.5, px: 1.5, py: 1 }}
            >
              {listed.length === 0 && <Box sx={{ typography: "body2", color: "text.secondary", py: 1 }}>No exam matches.</Box>}
              {listed.map((e) => (
                <Box key={e.id} sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 2, py: 0.75 }}>
                  <Box sx={{ minWidth: 0 }}>
                    {e.sided ? (
                      <Box role="group" aria-label={e.name}>
                        <Box sx={{ typography: "body1", pl: 4, pt: 0.5 }}>{e.name}</Box>
                        <Box sx={{ display: "flex", gap: 2, pl: 3 }}>
                          {(["left", "right"] as const).map((side) => (
                            <Checkbox
                              key={side}
                              checked={isPicked(e.id, side)}
                              onChange={(ev) => toggle(e, side, ev.target.checked)}
                              label={side === "left" ? "Left" : "Right"}
                              aria-label={examLabel(e.name, side)}
                            />
                          ))}
                        </Box>
                      </Box>
                    ) : (
                      <Checkbox checked={isPicked(e.id, null)} onChange={(ev) => toggle(e, null, ev.target.checked)} label={e.name} />
                    )}
                    <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap", typography: "caption", color: "text.secondary", ml: 4 }}>
                      <span>
                        {e.code} · {imagingModalityLabel[e.modality]}
                      </span>
                      {e.uses_radiation && <StatusMark tone="caution">Radiation</StatusMark>}
                    </Box>
                  </Box>
                  <MoneyText amount={e.service.price} sx={{ flexShrink: 0, typography: "body2", pt: 0.75 }} />
                </Box>
              ))}
            </Box>
          )}
        </Box>
        {preparations.length > 0 && (
          <Notice tone="calm" title="Tell the patient how to prepare">
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
              {preparations.map((e) => (
                <li key={e.id}>
                  <strong>{e.name}:</strong> {e.preparation}
                </li>
              ))}
            </Box>
          </Notice>
        )}
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "1fr 2fr" } }}>
          <Field label="Priority" htmlFor="img-priority">
            <Select id="img-priority" value={priority} onChange={(e) => setPriority(e.target.value as ImagingPriority)}>
              {options(priorityLabel).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="The question the exam should answer"
            htmlFor="img-info"
            optional
            error={touched ? problems.info : undefined}
            hint="Helps the radiologist, e.g. “Fall yesterday, fracture?”. Billing staff don't see it."
          >
            <Textarea id="img-info" rows={2} value={info} onChange={(e) => setInfo(e.target.value)} />
          </Field>
        </Box>
      </Box>
    </Dialog>
  );
}
