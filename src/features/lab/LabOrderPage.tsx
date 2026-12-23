"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { LabOrder, LabOrderItem, LabTest } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  ErrorNotice,
  Field,
  FormError,
  Input,
  LoadingBlock,
  Notice,
  PageHeader,
  PatientIdentity,
  ReasonDialog,
  TextLink,
  Textarea,
} from "@/components/ui";
import { sampleTypeLabel } from "@/lib/labels";
import { invalidateLab, useLabOrder, useLabTests } from "./api";
import { ResultValues } from "./LabOrderCard";
import { LostWriteNotice } from "@/components/orders/LostWriteNotice";
import { LabOrders } from "./LabOrders";
import { parameterReference } from "./shared";
import Box from "@mui/material/Box";

/**
 * One lab order for the lab (guide 3.0): take the samples once it is billed, send back a
 * sample that can't be used, enter and amend results (each save adds a version), and
 * verify someone else's results so they reach the clinicians.
 */
export function LabOrderPage() {
  const { orderId } = useParams<{ orderId: string }>();
  return (
    <Guard any={["lab:process", "lab:verify"]}>
      <OrderScreen orderId={orderId} />
    </Guard>
  );
}

type Lost = "collected" | "results" | "verified" | "rejected";
const LOST_WHAT: Record<Lost, string> = {
  collected: "the samples were recorded as taken",
  results: "the results were saved",
  verified: "the results were verified",
  rejected: "the sample was sent back",
};

function OrderScreen({ orderId }: { orderId: string }) {
  const { can, user } = useAuth();
  const qc = useQueryClient();
  const order = useLabOrder(orderId);
  const [collecting, setCollecting] = useState(false);
  // Ids, not items: after a reload (a 409 included) the dialogs show the newest version.
  const [enteringId, setEntering] = useState<string | null>(null);
  const [verifyingId, setVerifying] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<LabOrderItem | null>(null);
  const [lost, setLost] = useState<Lost | null>(null);
  const processes = can("lab:process");
  const verifies = can("lab:verify");

  if (order.error && !order.data) return <ErrorNotice error={order.error} onRetry={() => order.refetch()} />;
  if (!order.data) return <LoadingBlock label="Loading the lab order" />;
  const o = order.data;
  const billed = !!o.invoice && o.invoice.status !== "void";
  const waiting = o.items.filter((i) => i.status === "ordered");
  const entering = o.items.find((i) => i.id === enteringId) ?? null;
  const verifying = o.items.find((i) => i.id === verifyingId) ?? null;
  const reload = () => void invalidateLab(qc, o.patient.id);
  const onLost = (what: Lost) => {
    reload();
    setLost(what);
  };

  return (
    <>
      <Box sx={{ mb: 1, typography: "body2" }}>
        <TextLink href="/lab">Lab worklist</TextLink>
      </Box>
      <PageHeader
        title={`Lab order ${o.number}`}
        description={<PatientIdentity patient={o.patient} size="sm" href={`/patients/${o.patient.id}?tab=lab`} />}
        meta={
          o.admission_id && can("admissions:read") ? <TextLink href={`/admissions/${o.admission_id}?tab=tests`}>Ordered during a hospital stay</TextLink> : undefined
        }
        actions={
          processes &&
          billed &&
          waiting.length > 0 && (
            <Button variant="primary" onClick={() => setCollecting(true)}>
              Take samples
            </Button>
          )
        }
      />
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        {!billed && waiting.length > 0 && (
          <Notice tone="caution" title="Not billed yet">
            Samples are taken once the order is billed. Send the patient to the front desk first.
          </Notice>
        )}
        {lost && <LostWriteNotice what={LOST_WHAT[lost]} onDismiss={() => setLost(null)} />}
        <LabOrders
          orders={[o]}
          patientId={o.patient.id}
          extraItemActions={(_, item) => (
            <ItemActions
              item={item}
              userId={user?.id}
              processes={processes}
              verifies={verifies}
              onEnter={() => setEntering(item.id)}
              onVerify={() => setVerifying(item.id)}
              onReject={() => setRejecting(item)}
            />
          )}
        />
      </Box>

      {collecting && <CollectDialog order={o} onClose={() => setCollecting(false)} onLost={() => onLost("collected")} />}
      {entering && (
        <ResultsDialog
          order={o}
          item={entering}
          onClose={() => setEntering(null)}
          onLost={() => onLost("results")}
        />
      )}
      {verifying?.result && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setVerifying(null)}
          title={`Verify ${verifying.lab_test.name}?`}
          description={`Version ${verifying.result.version}, entered by ${verifying.result.recorded_by.full_name ?? "someone else"}.`}
          consequence="Clinicians see these results from now on. A later correction adds a new version that needs verifying again."
          confirmLabel="Verify results"
          tone="primary"
          onConfirm={async () => {
            try {
              await api.post(`/lab-orders/${o.id}/items/${verifying.id}/verify`, { version: verifying.result!.version });
              toast.success(`${verifying.lab_test.name} verified`);
              reload();
            } catch (err) {
              if (isApiError(err) && err.networkError) {
                onLost("verified");
                setVerifying(null);
                return;
              }
              // A 409 means someone amended them meanwhile: show the newer version.
              if (isApiError(err) && err.status === 409) reload();
              throw err;
            }
          }}
        >
          <ResultValues version={verifying.result} label={`${verifying.lab_test.name}, version ${verifying.result.version}`} />
        </ConfirmDialog>
      )}
      <ReasonDialog
        open={!!rejecting}
        onOpenChange={(open) => !open && setRejecting(null)}
        title={rejecting ? `Send back the ${rejecting.lab_test.name} sample?` : "Send back the sample"}
        consequence="The test goes back to waiting for a sample, and a new one must be taken. The rejected sample and why stay on the order."
        label="What is wrong with the sample"
        confirmLabel="Send back the sample"
        cancelLabel="Keep it"
        onConfirm={async (reason) => {
          if (!rejecting) return;
          try {
            await api.post(`/lab-orders/${o.id}/items/${rejecting.id}/sample-rejection`, { reason });
          } catch (err) {
            if (isApiError(err) && err.networkError) {
              onLost("rejected");
              setRejecting(null);
              return;
            }
            throw err;
          }
          toast.success(`${rejecting.lab_test.name}: a new sample is needed`);
          reload();
          setRejecting(null);
        }}
      />
    </>
  );
}

function ItemActions({
  item,
  userId,
  processes,
  verifies,
  onEnter,
  onVerify,
  onReject,
}: {
  item: LabOrderItem;
  userId: string | undefined;
  processes: boolean;
  verifies: boolean;
  onEnter: () => void;
  onVerify: () => void;
  onReject: () => void;
}) {
  const hasResults = !!item.result;
  const enteredByMe = !!item.result && item.result.recorded_by.id === userId;
  return (
    <>
      {verifies && item.status === "entered" && item.result && !item.result.verification && (
        enteredByMe ? (
          <Box component="span" sx={{ typography: "caption", color: "text.secondary", alignSelf: "center" }}>
            You entered these: someone else verifies them
          </Box>
        ) : (
          <Button size="sm" variant="primary" onClick={onVerify} aria-label={`Verify ${item.lab_test.name}`}>
            Verify
          </Button>
        )
      )}
      {processes && item.status === "collected" && !hasResults && (
        <Button size="sm" variant="primary" onClick={onEnter} aria-label={`Enter results for ${item.lab_test.name}`}>
          Enter results
        </Button>
      )}
      {processes && hasResults && item.status !== "cancelled" && (
        <Button size="sm" variant="ghost" onClick={onEnter} aria-label={`Amend results for ${item.lab_test.name}`}>
          Amend
        </Button>
      )}
      {processes && item.status === "collected" && !hasResults && (
        <Button size="sm" variant="ghost" onClick={onReject} aria-label={`Send back the ${item.lab_test.name} sample`}>
          Reject sample
        </Button>
      )}
    </>
  );
}

/** Record the samples of the chosen tests as taken now (by whoever is signed in). */
function CollectDialog({ order, onClose, onLost }: { order: LabOrder; onClose: () => void; onLost: () => void }) {
  const qc = useQueryClient();
  const waiting = order.items.filter((i) => i.status === "ordered");
  const [picked, setPicked] = useState<string[]>(waiting.map((i) => i.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = async () => {
    if (!picked.length) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(`/lab-orders/${order.id}/collect`, { item_ids: picked });
      void invalidateLab(qc, order.patient.id);
      toast.success(picked.length === 1 ? "Sample recorded as taken" : `${picked.length} samples recorded as taken`, {
        description: `Label the tubes ${order.number}.`,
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
      title={`Take samples for ${order.number}`}
      description={`${order.patient.full_name}. Check the patient's name and number before taking the sample, and label each tube ${order.number}.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={busy} disabled={!picked.length}>
            Record as taken
          </Button>
        </>
      }
    >
      <FormError error={error} />
      <Box role="group" aria-label="Samples taken" sx={{ display: "grid", gap: 1, mt: error ? 2 : 0 }}>
        {waiting.map((i) => (
          <Checkbox
            key={i.id}
            checked={picked.includes(i.id)}
            onChange={(e) => setPicked((p) => (e.target.checked ? [...p, i.id] : p.filter((x) => x !== i.id)))}
            label={i.lab_test.name}
            hint={`${i.lab_test.code} · ${sampleTypeLabel[i.lab_test.sample_type]}${i.rejections.length ? " · a new sample after a rejected one" : ""}`}
          />
        ))}
      </Box>
    </Dialog>
  );
}

const PLAIN_NUMBER = /^-?\d{1,10}(\.\d{1,4})?$/;

/**
 * Enter a test's results, or amend them: every save adds a version (based on the one
 * shown, so two people can't overwrite each other), and amending needs a reason. A lost
 * connection is never resent: a second save would add a second version.
 */
function ResultsDialog({ order, item, onClose, onLost }: { order: LabOrder; item: LabOrderItem; onClose: () => void; onLost: () => void }) {
  const qc = useQueryClient();
  const tests = useLabTests(true);
  const test: LabTest | undefined = tests.data?.find((t) => t.id === item.lab_test.id);
  const current = item.result;
  const amending = !!current;
  // The version the dialog opened on; a newer one arrives after a 409 reload.
  const [openedOn] = useState(current?.version ?? 0);
  const changedMeanwhile = !!current && current.version !== openedOn;
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries((current?.values ?? []).map((v) => [v.name, v.value])),
  );
  const [comment, setComment] = useState(current?.comment ?? "");
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const params = test?.parameters ?? [];
  const problemOf = (name: string, numeric: boolean) => {
    const v = (values[name] ?? "").trim();
    if (!v) return "Enter a result.";
    if (v.length > 200) return "At most 200 characters.";
    if (numeric && !PLAIN_NUMBER.test(v)) return "A plain number, like 12 or 12.5 (no units).";
    return undefined;
  };
  const problems = {
    values: Object.fromEntries(params.map((p) => [p.id, problemOf(p.name, p.kind === "numeric")])),
    comment: comment.trim().length > 1000 ? "At most 1000 characters." : undefined,
    reason: amending && reason.trim().length < 3 ? "Say why the results change (at least 3 characters)." : reason.trim().length > 500 ? "At most 500 characters." : undefined,
  };
  const invalid = Object.values(problems.values).some(Boolean) || !!problems.comment || !!problems.reason;

  const submit = async () => {
    setTouched(true);
    if (!test || invalid) return;
    const body = {
      values: params.map((p) => ({ parameter_id: p.id, value: values[p.name].trim() })),
      comment: comment.trim() || null,
      based_on_version: current?.version ?? 0,
      ...(amending ? { change_reason: reason.trim() } : {}),
    };
    setBusy(true);
    setError(null);
    try {
      await api.post(`/lab-orders/${order.id}/items/${item.id}/results`, body);
      void invalidateLab(qc, order.patient.id);
      toast.success(`${item.lab_test.name}: results saved`, { description: "Someone else verifies them before clinicians see them." });
      onClose();
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        onLost();
        onClose();
        return;
      }
      // 409: a newer version was saved meanwhile. Reload it; what was typed stays here.
      if (isApiError(err) && err.status === 409) void invalidateLab(qc, order.patient.id);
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
      title={`${amending ? "Amend" : "Enter"} ${item.lab_test.name} results`}
      description={
        amending
          ? `${order.number}, ${order.patient.full_name}. This adds version ${current.version + 1}; version ${current.version} stays in the history.`
          : `${order.number}, ${order.patient.full_name}. Values out of range are flagged when they are saved.`
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={busy} disabled={!test}>
            {amending ? "Save the amendment" : "Save results"}
          </Button>
        </>
      }
    >
      {tests.error && !tests.data ? (
        <ErrorNotice error={tests.error} onRetry={() => tests.refetch()} />
      ) : !tests.data ? (
        <LoadingBlock label="Loading the test's values" />
      ) : !test ? (
        <Notice tone="alert">This test isn&apos;t in the lab&apos;s catalogue any more. Reload the page.</Notice>
      ) : (
        <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
          <FormError error={error} />
          {changedMeanwhile && (
            <Notice tone="caution" title={`Version ${current.version} was saved meanwhile by ${current.recorded_by.full_name ?? "someone else"}`}>
              <Box sx={{ mt: 1 }}>
                <ResultValues version={current} label={`${item.lab_test.name}, version ${current.version}`} />
              </Box>
              <Box sx={{ mt: 1 }}>Check your values against it. Saving now adds version {current.version + 1}.</Box>
            </Notice>
          )}
          {amending && current.verification && (
            <Notice tone="caution">
              These results are verified. The amendment needs verifying again; until then clinicians keep seeing version {current.version}.
            </Notice>
          )}
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "1fr 1fr" } }}>
            {params.map((p) => (
              <Field
                key={p.id}
                label={p.unit ? `${p.name} (${p.unit})` : p.name}
                htmlFor={`lab-value-${p.id}`}
                required
                error={touched ? problems.values[p.id] : undefined}
                hint={`Reference: ${parameterReference(p)}${p.ranges.length ? ", or by the patient's sex and age" : ""}`}
              >
                <Input
                  id={`lab-value-${p.id}`}
                  value={values[p.name] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [p.name]: e.target.value }))}
                  inputMode={p.kind === "numeric" ? "decimal" : undefined}
                  autoComplete="off"
                />
              </Field>
            ))}
          </Box>
          <Field label="Comment" htmlFor="lab-comment" optional error={touched ? problems.comment : undefined}>
            <Textarea id="lab-comment" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
          </Field>
          {amending && (
            <Field label="Why the results change" htmlFor="lab-change-reason" required error={touched ? problems.reason : undefined}>
              <Textarea id="lab-change-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
          )}
        </Box>
      )}
    </Dialog>
  );
}
