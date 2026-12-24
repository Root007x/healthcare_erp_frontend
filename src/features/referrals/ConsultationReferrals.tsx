"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { Referral } from "@/api/types";
import { useDepartments, useDoctors } from "@/api/lookups";
import { invalidateReferrals, usePatientReferrals } from "@/api/referrals";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  Checkbox,
  DateTimeText,
  Dialog,
  ErrorNotice,
  Field,
  FormError,
  LoadingBlock,
  Notice,
  Person,
  ReasonDialog,
  Section,
  Select,
  Textarea,
  fieldAria,
} from "@/components/ui";
import { ReloadCheck } from "@/components/ReloadCheck";
import { ReferredTo, UrgencyMark } from "./shared";
import Box from "@mui/material/Box";
import ForwardRounded from "@mui/icons-material/ForwardRounded";

const REASON_MAX = 1000;

/**
 * Referrals made from this consultation (guide 3.6). Read with `consultations:read`
 * from the patient's list; the doctor who wrote the consultation refers, and only the
 * account that referred cancels (the server says if it was already seen).
 */
export function ConsultationReferrals({
  consultationId,
  patientId,
  patientName,
  doctorId,
  canRefer,
}: {
  consultationId: string;
  patientId: string;
  patientName: string;
  /** The consultation's doctor: they can't refer to themselves. */
  doctorId: string;
  /** The appointment's doctor, the consultation's author, with consultations:write. */
  canRefer: boolean;
}) {
  const { user, can } = useAuth();
  const qc = useQueryClient();
  const { data, error, refetch } = usePatientReferrals(patientId);
  const [referring, setReferring] = useState(false);
  const [cancelling, setCancelling] = useState<Referral | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const mine = data?.filter((r) => r.consultation_id === consultationId) ?? [];

  const cancel = async (reason: string) => {
    if (!cancelling) return;
    try {
      await api.post<Referral>(`/referrals/${cancelling.id}/cancel`, { reason });
      toast.success("Referral cancelled");
    } finally {
      // Also after an error: a lost answer may have saved it.
      void invalidateReferrals(qc);
    }
    setCancelling(null);
  };

  return (
    <Section
      title="Referrals"
      description="To a colleague or a department in this hospital. The front desk books the visit from its referral list."
      actions={
        canRefer ? (
          <Button icon={<ForwardRounded sx={{ fontSize: 16 }} aria-hidden />} onClick={() => setReferring(true)}>
            Refer
          </Button>
        ) : undefined
      }
    >
      {unconfirmed && (
        <Notice tone="caution" title="We couldn't confirm the referral" sx={{ mb: 2 }}>
          The connection dropped before the hospital&apos;s system answered.{" "}
          <ReloadCheck>The list below has been reloaded: if the referral is there, it was made. Refer again only if it isn&apos;t.</ReloadCheck>
        </Notice>
      )}
      {error && !data ? (
        <ErrorNotice compact error={error} onRetry={() => refetch()} />
      ) : !data ? (
        <LoadingBlock label="Loading referrals" sx={{ py: 3 }} />
      ) : mine.length === 0 ? (
        <Box component="p" sx={{ m: 0, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
          No referrals from this consultation.
        </Box>
      ) : (
        <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", "& > :not(:last-child)": { mb: 2 } }}>
          {mine.map((r) => {
            const mayCancel = !r.cancellation && can("consultations:write") && !!user && r.referred_by.id === user.id;
            return (
              <Box
                component="li"
                key={r.id}
                sx={{
                  borderTop: 1,
                  borderColor: "divider",
                  pt: 2,
                  "&:first-of-type": { borderTop: 0, pt: 0 },
                  color: r.cancellation ? "text.muted" : undefined,
                }}
              >
                <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between", gap: 1 }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
                    <ReferredTo doctor={r.to_doctor} department={r.to_department} />
                    <UrgencyMark urgency={r.urgency} />
                  </Box>
                  {mayCancel && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setCancelling(r)}
                      aria-label={`Cancel the referral to ${r.to_doctor ? r.to_doctor.full_name : r.to_department.name}`}
                    >
                      Cancel referral
                    </Button>
                  )}
                </Box>
                <Box component="p" sx={{ m: 0, mt: 1, whiteSpace: "pre-wrap" }}>
                  {r.reason}
                </Box>
                <Box component="p" sx={{ m: 0, mt: 0.5, fontSize: "0.8125rem", color: "text.muted" }}>
                  <DateTimeText iso={r.referred_at} />
                  {r.cancellation && (
                    <>
                      {" "}
                      · Cancelled by <Person person={r.cancellation.cancelled_by} />: {r.cancellation.reason}
                    </>
                  )}
                </Box>
              </Box>
            );
          })}
        </Box>
      )}

      {canRefer && (
        <ReferDialog
          open={referring}
          onOpenChange={setReferring}
          consultationId={consultationId}
          patientName={patientName}
          doctorId={doctorId}
          onLost={() => {
            setUnconfirmed(true);
            void invalidateReferrals(qc);
          }}
          onDone={() => setUnconfirmed(false)}
        />
      )}
      <ReasonDialog
        open={!!cancelling}
        onOpenChange={(o) => !o && setCancelling(null)}
        title="Cancel this referral?"
        consequence={
          cancelling ? (
            <>
              The referral to {cancelling.to_doctor ? cancelling.to_doctor.full_name : cancelling.to_department.name} leaves
              the front desk&apos;s list as cancelled. A visit already booked for it stays booked. It can&apos;t be undone:
              refer again if needed.
            </>
          ) : null
        }
        confirmLabel="Cancel referral"
        onConfirm={cancel}
      />
    </Section>
  );
}

function ReferDialog({
  open,
  onOpenChange,
  consultationId,
  patientName,
  doctorId,
  onLost,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  consultationId: string;
  patientName: string;
  doctorId: string;
  onLost: () => void;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const departments = useDepartments();
  const doctors = useDoctors();
  const [department, setDepartment] = useState("");
  const [toDoctor, setToDoctor] = useState("");
  const [urgent, setUrgent] = useState(false);
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const practising = (doctors.data ?? []).filter((d) => d.id !== doctorId && d.departments.some((x) => x.id === department));
  const trimmed = reason.trim();
  const reasonError =
    trimmed.length < 3 ? "Give the reason, at least 3 characters." : trimmed.length > REASON_MAX ? `Keep it under ${REASON_MAX} characters.` : undefined;
  // 422s name a body field; anything else shows at the top through FormError.
  const fieldErrors: Record<string, string> = isApiError(error)
    ? Object.fromEntries(error.fields.filter((f) => f.loc.length === 2).map((f) => [String(f.loc[1]), f.msg]))
    : {};

  const reset = () => {
    setDepartment("");
    setToDoctor("");
    setUrgent(false);
    setReason("");
    setTouched(false);
    setError(null);
  };
  const close = (o: boolean) => {
    if (busy) return;
    if (!o) reset();
    onOpenChange(o);
  };

  const submit = async () => {
    setTouched(true);
    if (!department || reasonError) return;
    setBusy(true);
    setError(null);
    try {
      await api.post<Referral>(`/consultations/${consultationId}/referrals`, {
        to_department_id: department,
        ...(toDoctor ? { to_doctor_id: toDoctor } : {}),
        urgency: urgent ? "urgent" : "routine",
        reason: trimmed,
      });
      void invalidateReferrals(qc);
      toast.success(`Referral made for ${patientName}`);
      onDone();
      reset();
      onOpenChange(false);
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        // Never resend: a second POST makes a second referral (guide 9.3).
        onLost();
        reset();
        onOpenChange(false);
      } else {
        setError(err);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      dismissable={!busy}
      confirmDiscard={!!trimmed || !!department}
      title="Refer to a colleague"
      description={`For ${patientName}. The front desk sees who and where, not the reason.`}
      footer={
        <>
          <Button variant="ghost" onClick={() => close(false)} disabled={busy}>
            Go back
          </Button>
          <Button variant="primary" onClick={submit} loading={busy}>
            Refer
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} />
        <Field
          label="Department"
          htmlFor="refer-dept"
          required
          error={(touched && !department ? "Choose the department." : undefined) ?? fieldErrors.to_department_id}
        >
          <Select
            id="refer-dept"
            value={department}
            onChange={(e) => {
              setDepartment(e.target.value);
              setToDoctor("");
            }}
          >
            <option value="" disabled>
              Choose
            </option>
            {departments.data
              ?.filter((d) => d.is_active)
              .map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
          </Select>
        </Field>
        <Field
          label="Doctor"
          htmlFor="refer-doctor"
          optional
          hint="Leave it as any doctor to let the front desk book whoever is free there."
          error={fieldErrors.to_doctor_id}
        >
          <Select id="refer-doctor" value={toDoctor} onChange={(e) => setToDoctor(e.target.value)} disabled={!department}>
            <option value="">Any doctor in the department</option>
            {practising.map((d) => (
              <option key={d.id} value={d.id}>
                {d.full_name}
              </option>
            ))}
          </Select>
        </Field>
        <Checkbox
          label="Urgent"
          hint="Listed first on the front desk's referral list."
          checked={urgent}
          onChange={(e) => setUrgent(e.target.checked)}
        />
        <Field
          label="Reason"
          htmlFor="refer-reason"
          required
          error={(touched ? reasonError : undefined) ?? fieldErrors.reason}
          hint={`For the colleague. ${trimmed.length} of ${REASON_MAX} characters.`}
        >
          <Textarea
            {...fieldAria("refer-reason", touched ? reasonError : undefined, true)}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={REASON_MAX}
            rows={4}
          />
        </Field>
      </Box>
    </Dialog>
  );
}
