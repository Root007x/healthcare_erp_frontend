"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { ImagingOrder, ImagingOrderItem } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { LostWriteNotice } from "@/components/orders/LostWriteNotice";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  ErrorNotice,
  Field,
  FormError,
  LoadingBlock,
  Notice,
  PageHeader,
  PatientIdentity,
  StatusMark,
  TextLink,
  Textarea,
} from "@/components/ui";
import { imagingModalityLabel } from "@/lib/labels";
import { invalidateImaging, useImagingExams, useImagingOrder, useReportHistory } from "./api";
import { ReportText } from "./ImagingOrderCard";
import { ImagingOrders } from "./ImagingOrders";
import { examLabel, useAsksAboutPregnancy } from "./shared";
import Box from "@mui/material/Box";

const MAX_LINES = 200;

/**
 * One imaging order for imaging staff (guide 3.16 steps 3 to 5): record exams as done
 * once billed (asking about pregnancy before radiation), write and amend reports (each
 * save adds a version), and sign them as a doctor so they reach the clinicians.
 */
export function ImagingOrderPage() {
  const { orderId } = useParams<{ orderId: string }>();
  return (
    <Guard any={["imaging:perform", "imaging:report"]}>
      <OrderScreen orderId={orderId} />
    </Guard>
  );
}

type Lost = "performed" | "report" | "signed";
const LOST_WHAT: Record<Lost, string> = {
  performed: "the exams were recorded as done",
  report: "the report was saved",
  signed: "the report was signed",
};

function OrderScreen({ orderId }: { orderId: string }) {
  const { can, doctorId } = useAuth();
  const qc = useQueryClient();
  const order = useImagingOrder(orderId);
  const [performing, setPerforming] = useState(false);
  // Ids, not items: after a reload (a 409 included) the dialogs show the newest version.
  const [writingId, setWriting] = useState<string | null>(null);
  const [signingId, setSigning] = useState<string | null>(null);
  const [lost, setLost] = useState<Lost | null>(null);
  const performs = can("imaging:perform");
  const writes = performs || can("imaging:report");
  // Only a doctor's own linked account signs; the button is hidden for anyone else.
  const signs = can("imaging:report") && !!doctorId;

  if (order.error && !order.data) return <ErrorNotice error={order.error} onRetry={() => order.refetch()} />;
  if (!order.data) return <LoadingBlock label="Loading the imaging order" />;
  const o = order.data;
  const billed = !!o.invoice && o.invoice.status !== "void";
  const waiting = o.items.filter((i) => i.status === "ordered");
  const writing = o.items.find((i) => i.id === writingId) ?? null;
  const signing = o.items.find((i) => i.id === signingId) ?? null;
  const reload = () => void invalidateImaging(qc, o.patient.id);
  const onLost = (what: Lost) => {
    reload();
    setLost(what);
  };

  return (
    <>
      <Box sx={{ mb: 1, typography: "body2" }}>
        <TextLink href="/imaging">Imaging worklist</TextLink>
      </Box>
      <PageHeader
        title={`Imaging order ${o.number}`}
        description={<PatientIdentity patient={o.patient} size="sm" href={`/patients/${o.patient.id}?tab=imaging`} />}
        meta={
          o.admission_id && can("admissions:read") ? <TextLink href={`/admissions/${o.admission_id}?tab=tests`}>Ordered during a hospital stay</TextLink> : undefined
        }
        actions={
          performs &&
          billed &&
          waiting.length > 0 && (
            <Button variant="primary" onClick={() => setPerforming(true)}>
              Record exams done
            </Button>
          )
        }
      />
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        {!billed && waiting.length > 0 && (
          <Notice tone="caution" title="Not billed yet">
            Exams are done once the order is billed. Send the patient to the front desk first.
          </Notice>
        )}
        {lost && <LostWriteNotice what={LOST_WHAT[lost]} onDismiss={() => setLost(null)} />}
        <ImagingOrders
          orders={[o]}
          patientId={o.patient.id}
          extraItemActions={(_, item) => (
            <>
              {signs && item.status === "reported" && item.report && !item.report.signature && (
                <Button size="sm" variant="primary" onClick={() => setSigning(item.id)} aria-label={`Sign the report of ${examLabel(item.exam_name, item.side)}`}>
                  Sign
                </Button>
              )}
              {writes && item.status === "performed" && !item.report && (
                <Button size="sm" variant="primary" onClick={() => setWriting(item.id)} aria-label={`Write the report of ${examLabel(item.exam_name, item.side)}`}>
                  Write report
                </Button>
              )}
              {writes && item.report && item.status !== "cancelled" && (
                <Button size="sm" variant="ghost" onClick={() => setWriting(item.id)} aria-label={`Amend the report of ${examLabel(item.exam_name, item.side)}`}>
                  Amend
                </Button>
              )}
            </>
          )}
        />
      </Box>

      {performing && <PerformDialog order={o} onClose={() => setPerforming(false)} onLost={() => onLost("performed")} />}
      {writing && <ReportDialog order={o} item={writing} onClose={() => setWriting(null)} onLost={() => onLost("report")} />}
      {signing?.report && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setSigning(null)}
          title={`Sign the report of ${examLabel(signing.exam_name, signing.side)}?`}
          description={`Version ${signing.report.version}, written by ${signing.report.recorded_by.full_name ?? "imaging"}. Signed under your name.`}
          consequence="Clinicians see it from now on, and it goes on the printed report. A later change adds a version that needs signing again."
          confirmLabel="Sign report"
          tone="primary"
          onConfirm={async () => {
            const target = signing;
            try {
              await api.post(`/imaging-orders/${o.id}/items/${target.id}/sign`, { version: target.report!.version });
            } catch (err) {
              if (isApiError(err) && err.networkError) {
                onLost("signed");
                setSigning(null);
                return;
              }
              // A 409 means someone changed it meanwhile: show the newer version.
              if (isApiError(err) && err.status === 409) reload();
              throw err;
            }
            reload();
            if (target.report!.urgent_finding && !o.ordering_doctor && o.referred_by) {
              toast.warning("Phone the doctor who asked for this exam", {
                description: `${o.referred_by} isn't told automatically about an urgent finding.`,
                duration: 15_000,
              });
            } else toast.success(`${examLabel(target.exam_name, target.side)}: report signed`);
          }}
        >
          <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
            {signing.report.urgent_finding &&
              (o.ordering_doctor ? (
                <Notice tone="caution" title="Urgent finding">
                  {o.ordering_doctor.full_name} is emailed once you sign, and it waits on their urgent findings list until they acknowledge it.
                </Notice>
              ) : (
                <Notice tone="alert" title="Urgent finding: phone the doctor">
                  This exam was asked for by {o.referred_by ?? "an outside doctor"}. Nobody is told automatically: phone them once it is signed.
                </Notice>
              ))}
            <ReportText version={signing.report} />
          </Box>
        </ConfirmDialog>
      )}
    </>
  );
}

/** Record the chosen exams as done now, by whoever is signed in. */
function PerformDialog({ order, onClose, onLost }: { order: ImagingOrder; onClose: () => void; onLost: () => void }) {
  const qc = useQueryClient();
  const exams = useImagingExams(true);
  const waiting = order.items.filter((i) => i.status === "ordered");
  const [picked, setPicked] = useState<string[]>(waiting.map((i) => i.id));
  const [checked, setChecked] = useState(false);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const asksForThisPatient = useAsksAboutPregnancy(order.patient);
  const radiation = new Set((exams.data ?? []).filter((e) => e.uses_radiation).map((e) => e.id));
  const pickedItems = waiting.filter((i) => picked.includes(i.id));
  const ask = asksForThisPatient && pickedItems.some((i) => radiation.has(i.exam.id));
  const problem = !picked.length ? "Choose the exams that were done." : ask && !checked ? "Ask about pregnancy before an exam that uses radiation." : null;

  const submit = async () => {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(`/imaging-orders/${order.id}/perform`, { item_ids: picked, pregnancy_checked: ask && checked });
      void invalidateImaging(qc, order.patient.id);
      toast.success(picked.length === 1 ? "Exam recorded as done" : `${picked.length} exams recorded as done`, {
        description: `Label the images ${order.number}.`,
      });
      onClose();
    } catch (err) {
      if (isApiError(err) && err.networkError) {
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
      onOpenChange={(open) => !open && !busy && onClose()}
      dismissable={!busy}
      title={`Exams done for ${order.number}`}
      description={`${order.patient.full_name}. Check the patient's name and number before the exam, and label the images ${order.number}.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={busy} disabled={exams.isPending}>
            Record as done
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} message={touched ? problem : null} />
        <Box role="group" aria-label="Exams done" sx={{ display: "grid", gap: 1 }}>
          {waiting.map((i) => (
            <Checkbox
              key={i.id}
              checked={picked.includes(i.id)}
              onChange={(e) => setPicked((p) => (e.target.checked ? [...p, i.id] : p.filter((x) => x !== i.id)))}
              label={examLabel(i.exam_name, i.side)}
              hint={`${i.exam.code} · ${imagingModalityLabel[i.exam.modality]}${radiation.has(i.exam.id) ? " · uses radiation" : ""}`}
            />
          ))}
        </Box>
        {exams.error && !exams.data && <ErrorNotice compact error={exams.error} onRetry={() => exams.refetch()} />}
        {ask && (
          <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: "warning.container" }}>
            <Checkbox
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              label="I asked about pregnancy and it is safe to go ahead"
              hint="Needed before radiation for a patient who may be pregnant. The answer is kept on the exam."
            />
          </Box>
        )}
      </Box>
    </Dialog>
  );
}

function linesOf(text: string): number {
  // As the server counts: trailing spaces dropped, runs of blank lines joined.
  let n = 0;
  let blank = false;
  for (const line of text.trim().split(/\r?\n/)) {
    const empty = !line.trim();
    if (empty && blank) continue;
    blank = empty;
    n += 1;
  }
  return n;
}

function textProblem(text: string, min: number, max: number): string | undefined {
  const t = text.trim();
  if (t.length < min) return `At least ${min} characters.`;
  if (t.length > max) return `At most ${max} characters.`;
  if (linesOf(t) > MAX_LINES) return `At most ${MAX_LINES} lines.`;
  return undefined;
}

/**
 * Write a report, or amend it: every save adds a version based on the one shown (two
 * people can't overwrite each other). Once any version is signed, a change needs a
 * reason and signing again. A lost connection is never resent.
 */
function ReportDialog({ order, item, onClose, onLost }: { order: ImagingOrder; item: ImagingOrderItem; onClose: () => void; onLost: () => void }) {
  const qc = useQueryClient();
  const current = item.report;
  const amending = !!current;
  // Whether any version was signed decides if a reason is needed: the history knows.
  const history = useReportHistory(order.id, item.id, amending);
  const everSigned = item.status === "signed" || !!history.data?.some((v) => v.signature);
  const [openedOn] = useState(current?.version ?? 0);
  const changedMeanwhile = !!current && current.version !== openedOn;
  const [findings, setFindings] = useState(current?.findings ?? "");
  const [impression, setImpression] = useState(current?.impression ?? "");
  const [urgent, setUrgent] = useState(current?.urgent_finding ?? false);
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const label = examLabel(item.exam_name, item.side);

  const problems = {
    findings: textProblem(findings, 3, 10000),
    impression: textProblem(impression, 3, 3000),
    reason: everSigned && reason.trim().length < 3 ? "Say why the signed report changes (at least 3 characters)." : reason.trim().length > 500 ? "At most 500 characters." : undefined,
  };

  const submit = async () => {
    setTouched(true);
    if (Object.values(problems).some(Boolean) || (amending && history.isPending)) return;
    const body = {
      findings: findings.trim(),
      impression: impression.trim(),
      based_on_version: current?.version ?? 0,
      urgent_finding: urgent,
      ...(everSigned ? { change_reason: reason.trim() } : {}),
    };
    setBusy(true);
    setError(null);
    try {
      await api.post(`/imaging-orders/${order.id}/items/${item.id}/reports`, body);
      void invalidateImaging(qc, order.patient.id);
      toast.success(`${label}: report saved`, { description: "A doctor signs it before clinicians see it." });
      onClose();
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        onLost();
        onClose();
        return;
      }
      // 409: a newer version was saved meanwhile. Reload it; what was typed stays here.
      if (isApiError(err) && err.status === 409) void invalidateImaging(qc, order.patient.id);
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      dismissable={!busy}
      confirmDiscard
      size="lg"
      title={`${amending ? "Amend the report" : "Report"}: ${label}`}
      description={
        amending
          ? `${order.number}, ${order.patient.full_name}. This adds version ${current.version + 1}; version ${current.version} stays in the history.`
          : `${order.number}, ${order.patient.full_name}.${order.clinical_info ? ` Question: ${order.clinical_info}` : ""}`
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={busy} disabled={amending && history.isPending}>
            {amending ? "Save the amendment" : "Save report"}
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} />
        {amending && history.error && <ErrorNotice compact error={history.error} onRetry={() => history.refetch()} />}
        {changedMeanwhile && (
          <Notice tone="caution" title={`Version ${current.version} was saved meanwhile by ${current.recorded_by.full_name ?? "someone else"}`}>
            <Box sx={{ mt: 1 }}>
              <ReportText version={current} />
            </Box>
            <Box sx={{ mt: 1 }}>Check your text against it. Saving now adds version {current.version + 1}.</Box>
          </Notice>
        )}
        {amending && everSigned && (
          <Notice tone="caution">
            A version of this report is signed. The amendment needs signing again; until then clinicians keep seeing the signed one.
          </Notice>
        )}
        <Field label="Findings" htmlFor="img-findings" required error={touched ? problems.findings : undefined} hint={`What the images show. At most ${MAX_LINES} lines.`}>
          <Textarea id="img-findings" rows={8} value={findings} onChange={(e) => setFindings(e.target.value)} />
        </Field>
        <Field label="Impression" htmlFor="img-impression" required error={touched ? problems.impression : undefined} hint="The conclusion: what clinicians read first.">
          <Textarea id="img-impression" rows={3} value={impression} onChange={(e) => setImpression(e.target.value)} />
        </Field>
        <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: urgent ? "error.container" : "background.default", border: 1, borderColor: urgent ? "transparent" : "divider" }}>
          <Checkbox
            checked={urgent}
            onChange={(e) => setUrgent(e.target.checked)}
            label="Urgent: tell the doctor now"
            hint={
              order.ordering_doctor
                ? `Once signed, ${order.ordering_doctor.full_name} is emailed and it waits on their urgent findings list.`
                : `Asked for by ${order.referred_by ?? "an outside doctor"}: nobody is told automatically, so phone them once it is signed.`
            }
          />
          {urgent && (
            <Box sx={{ mt: 1 }}>
              <StatusMark tone="alert">Urgent finding</StatusMark>
            </Box>
          )}
        </Box>
        {everSigned && (
          <Field label="Why the signed report changes" htmlFor="img-change-reason" required error={touched ? problems.reason : undefined}>
            <Textarea id="img-change-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
      </Box>
    </Dialog>
  );
}
