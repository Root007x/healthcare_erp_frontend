"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { LabOrder, LabPriority } from "@/api/types";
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
  SearchInput,
  Select,
  Textarea,
} from "@/components/ui";
import { fromCents, toCents } from "@/lib/money";
import { options, priorityLabel, sampleTypeLabel } from "@/lib/labels";
import { invalidateLab, useLabTests } from "./api";
import Box from "@mui/material/Box";

export type OrderTarget =
  /** A doctor's order from their own consultation. */
  | { kind: "consultation"; consultationId: string }
  /** Any doctor's order for a patient in hospital (guide 3.15). */
  | { kind: "admission"; admissionId: string }
  /** The front desk, from an outside doctor's paper (`referred_by`). */
  | { kind: "patient" };

const MAX_TESTS = 30;

/**
 * Order lab tests (guide 3.0): from a consultation by its doctor, or at the front desk
 * for an outside doctor's request. Placing an order creates it, so a lost connection
 * is never resent: the patient's orders are reloaded and `onLost` says to check them.
 */
export function OrderTestsDialog({
  target,
  patientId,
  patientName,
  onClose,
  onLost,
}: {
  target: OrderTarget;
  patientId: string;
  patientName: string;
  onClose: () => void;
  onLost: () => void;
}) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const tests = useLabTests(false);
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [priority, setPriority] = useState<LabPriority>("routine");
  const [info, setInfo] = useState("");
  const [referredBy, setReferredBy] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const referred = target.kind === "patient";

  const q = search.trim().toLowerCase();
  const all = tests.data ?? [];
  const listed = all.filter((t) => !q || t.name.toLowerCase().includes(q) || t.code.toLowerCase().includes(q));
  const chosen = picked.map((id) => all.find((t) => t.id === id)).filter((t) => !!t);
  const total = chosen.reduce((sum, t) => sum + toCents(t.service.price), 0n);

  const problems = {
    tests: picked.length === 0 ? "Choose at least one test." : picked.length > MAX_TESTS ? `At most ${MAX_TESTS} tests on one order.` : undefined,
    info: info.trim().length > 500 ? "At most 500 characters." : undefined,
    referredBy: !referred
      ? undefined
      : referredBy.trim().length < 2
        ? "Name the doctor (and clinic) on the paper."
        : referredBy.trim().length > 200
          ? "At most 200 characters."
          : undefined,
  };

  const toggle = (id: string, on: boolean) => setPicked((p) => (on ? [...p, id] : p.filter((x) => x !== id)));

  const submit = async () => {
    setTouched(true);
    if (Object.values(problems).some(Boolean)) return;
    const body = {
      test_ids: picked,
      priority,
      clinical_info: info.trim() || null,
      ...(referred ? { referred_by: referredBy.trim() } : {}),
    };
    const path =
      target.kind === "consultation"
        ? `/consultations/${target.consultationId}/lab-orders`
        : target.kind === "admission"
          ? `/admissions/${target.admissionId}/lab-orders`
          : `/patients/${patientId}/lab-orders`;
    setBusy(true);
    setError(null);
    try {
      const order = await api.post<LabOrder>(path, body);
      void invalidateLab(qc, patientId);
      toast.success(`${order.number} ordered`, {
        description: can("billing:collect") ? "Bill it so the lab can take the samples." : "The front desk bills it; then the lab takes the samples.",
      });
      onClose();
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        // Placing it again could order every test twice: reload and let the user check.
        void invalidateLab(qc, patientId);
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
      title={referred ? `Order tests for ${patientName}` : "Order lab tests"}
      description={
        referred
          ? "From an outside doctor's request. Tests a doctor here asks for are ordered from the consultation or the hospital stay."
          : `For ${patientName}. The front desk bills the order, then the lab takes the samples.`
      }
      footer={
        <>
          <Box sx={{ mr: "auto", typography: "body2", color: "text.secondary" }}>
            {chosen.length} test{chosen.length === 1 ? "" : "s"}
            {chosen.length > 0 && (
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
            Order tests
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} message={touched ? (problems.tests ?? null) : null} />
        {referred && (
          <Field label="Asked for by" htmlFor="lab-referred-by" required error={touched ? problems.referredBy : undefined} hint="The doctor and clinic on the paper.">
            <Input id="lab-referred-by" value={referredBy} onChange={(e) => setReferredBy(e.target.value)} placeholder="Dr A. Haque, Green Life Clinic" autoComplete="off" />
          </Field>
        )}
        <Box>
          <Box sx={{ typography: "subtitle2", mb: 1 }}>Tests</Box>
          <SearchInput value={search} onChange={setSearch} label="Find a test" placeholder="Code or name" />
          {tests.error && !tests.data ? (
            <ErrorNotice compact sx={{ mt: 1 }} error={tests.error} onRetry={() => tests.refetch()} />
          ) : !tests.data ? (
            <LoadingBlock label="Loading the lab's tests" sx={{ py: 3 }} />
          ) : (
            <Box
              role="group"
              aria-label="Tests to order"
              sx={{ mt: 1, maxHeight: 280, overflowY: "auto", border: 1, borderColor: "divider", borderRadius: 1.5, px: 1.5, py: 1 }}
            >
              {listed.length === 0 && <Box sx={{ typography: "body2", color: "text.secondary", py: 1 }}>No test matches.</Box>}
              {listed.map((t) => (
                <Box key={t.id} sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 2, py: 0.5 }}>
                  <Checkbox
                    checked={picked.includes(t.id)}
                    onChange={(e) => toggle(t.id, e.target.checked)}
                    label={t.name}
                    hint={`${t.code} · ${sampleTypeLabel[t.sample_type]} · ${t.parameters.map((p) => p.name).join(", ")}`}
                  />
                  <MoneyText amount={t.service.price} sx={{ flexShrink: 0, typography: "body2", pt: 0.75 }} />
                </Box>
              ))}
            </Box>
          )}
        </Box>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "1fr 2fr" } }}>
          <Field label="Priority" htmlFor="lab-priority">
            <Select id="lab-priority" value={priority} onChange={(e) => setPriority(e.target.value as LabPriority)}>
              {options(priorityLabel).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Why the tests are needed"
            htmlFor="lab-info"
            optional
            error={touched ? problems.info : undefined}
            hint="Helps the lab, e.g. “Fever for 5 days”. Billing staff don't see it."
          >
            <Textarea id="lab-info" rows={2} value={info} onChange={(e) => setInfo(e.target.value)} />
          </Field>
        </Box>
      </Box>
    </Dialog>
  );
}
