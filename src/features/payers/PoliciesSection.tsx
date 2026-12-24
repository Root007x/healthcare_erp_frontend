"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import { coversDay, payerKeys, useActivePayers, usePolicies } from "@/api/payers";
import type { Policy } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  DateInput,
  DayText,
  Dialog,
  ErrorNotice,
  Field,
  FormError,
  Ident,
  Input,
  LoadingBlock,
  Notice,
  Section,
  Select,
  StatusMark,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  fieldAria,
} from "@/components/ui";
import { ReloadCheck } from "@/components/ReloadCheck";
import { changedFields, serverFormError } from "@/lib/forms";
import { useHospitalToday } from "@/lib/hooks";
import Box from "@mui/material/Box";
import { visuallyHidden } from "@/theme/visuallyHidden";

export const percentText = (p: string) => `${Number(p)}%`;

/** Who covers this patient's bills, on their billing tab next to the balance (guide 3.9). */
export function PoliciesSection({ patientId }: { patientId: string }) {
  const { can } = useAuth();
  const today = useHospitalToday();
  const { data, error, refetch } = usePolicies(patientId);
  const [open, setOpen] = useState<Policy | "new" | null>(null);
  const canEdit = can("claims:manage");

  return (
    <Section
      title="Insurance and company cover"
      actions={
        canEdit && (
          <Button size="sm" onClick={() => setOpen("new")}>
            Add policy
          </Button>
        )
      }
    >
      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} compact />
      ) : !data ? (
        <LoadingBlock label="Loading the policies" sx={{ py: 2 }} />
      ) : data.length === 0 ? (
        <Box component="p" sx={{ m: 0, typography: "body2", color: "text.secondary" }}>
          No insurer or company covers this patient.
        </Box>
      ) : (
        <Table label="Policies">
          <THead>
            <tr>
              <TH>Insurer or company</TH>
              <TH>Member number</TH>
              <TH align="right">Covers</TH>
              <TH>Valid</TH>
              <TH>Status</TH>
              {canEdit && (
                <TH>
                  <Box component="span" sx={visuallyHidden}>
                    Actions
                  </Box>
                </TH>
              )}
            </tr>
          </THead>
          <TBody>
            {data.map((p) => {
              const live = p.is_active && coversDay(p, today);
              return (
                <TR key={p.id} muted={!live}>
                  <TD>{p.payer.name}</TD>
                  <TD>
                    <Ident>{p.member_number}</Ident>
                  </TD>
                  <TD align="right">{percentText(p.cover_percent)}</TD>
                  <TD>
                    <Validity policy={p} />
                  </TD>
                  <TD>
                    {!p.is_active ? (
                      <StatusMark tone="muted">Inactive</StatusMark>
                    ) : p.valid_until && p.valid_until < today ? (
                      <StatusMark tone="muted">Expired</StatusMark>
                    ) : p.valid_from && p.valid_from > today ? (
                      <StatusMark tone="calm">Not started</StatusMark>
                    ) : (
                      <StatusMark tone="scrub">Active</StatusMark>
                    )}
                  </TD>
                  {canEdit && (
                    <TD align="right" sx={{ py: 0.75 }}>
                      <Button size="sm" variant="ghost" onClick={() => setOpen(p)} aria-label={`Change the ${p.payer.name} policy`}>
                        Change
                      </Button>
                    </TD>
                  )}
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
      {open && <PolicyDialog patientId={patientId} policy={open === "new" ? null : open} onClose={() => setOpen(null)} />}
    </Section>
  );
}

function Validity({ policy: p }: { policy: Policy }) {
  if (!p.valid_from && !p.valid_until) return <>No end date</>;
  if (!p.valid_from) return <>Until <DayText day={p.valid_until} /></>;
  if (!p.valid_until) return <>From <DayText day={p.valid_from} /></>;
  return (
    <>
      <DayText day={p.valid_from} /> to <DayText day={p.valid_until} />
    </>
  );
}

const day = z.string().transform((v) => (v === "" ? null : v));
const schema = z
  .object({
    payer_id: z.string().min(1, "Choose who pays."),
    member_number: z.string().trim().min(1, "The member or employee number on their card.").max(50, "At most 50 characters."),
    cover_percent: z
      .string()
      .trim()
      .refine((v) => /^\d{1,3}(\.\d{1,2})?$/.test(v) && Number(v) > 0 && Number(v) <= 100, "Above 0 and up to 100, like 80.")
      .transform((v) => Number(v).toFixed(2)),
    valid_from: day,
    valid_until: day,
  })
  .refine((v) => !v.valid_from || !v.valid_until || v.valid_from <= v.valid_until, {
    path: ["valid_until"],
    message: "It can't end before it starts.",
  });
type In = z.input<typeof schema>;
type Out = z.output<typeof schema>;
const FIELDS = ["payer_id", "member_number", "cover_percent", "valid_from", "valid_until"] as const;

function PolicyDialog({ patientId, policy, onClose }: { patientId: string; policy: Policy | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const payers = useActivePayers();
  const [top, setTop] = useState<unknown>(null);
  const [lost, setLost] = useState(false);
  const [toggling, setToggling] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<In, unknown, Out>({
    resolver: zodResolver(schema),
    defaultValues: {
      payer_id: policy?.payer.id ?? "",
      member_number: policy?.member_number ?? "",
      cover_percent: policy ? String(Number(policy.cover_percent)) : "",
      valid_from: policy?.valid_from ?? "",
      valid_until: policy?.valid_until ?? "",
    },
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: payerKeys.policies(patientId) });

  const onSubmit = async (v: Out) => {
    setTop(null);
    try {
      if (policy) {
        // The payer can't change: a policy with another one is a new policy.
        const { payer_id: _payer, ...rest } = v;
        const diff = changedFields<typeof rest>(policy, rest);
        if (Object.keys(diff).length) await api.patch<Policy>(`/policies/${policy.id}`, diff);
        toast.success("Policy saved");
      } else {
        const made = await api.post<Policy>(`/patients/${patientId}/policies`, v);
        toast.success(`${made.payer.name} policy added`);
      }
      onClose();
    } catch (err) {
      // Adding again after a lost answer would make a second policy (guide 9.3).
      if (!policy && isApiError(err) && err.networkError) setLost(true);
      else setTop(serverFormError(err, setError, FIELDS));
    } finally {
      refresh();
    }
  };

  const toggle = async () => {
    if (!policy) return;
    setToggling(true);
    setTop(null);
    try {
      await api.patch<Policy>(`/policies/${policy.id}`, { is_active: !policy.is_active });
      toast.success(policy.is_active ? "Policy deactivated" : "Policy active again");
      onClose();
    } catch (err) {
      setTop(err);
    } finally {
      refresh();
      setToggling(false);
    }
  };

  if (lost)
    return (
      <Dialog
        open
        onOpenChange={onClose}
        title="Check before trying again"
        size="sm"
        footer={
          <Button variant="primary" onClick={onClose} autoFocus>
            Check the policies
          </Button>
        }
      >
        <Notice tone="caution" live="assertive" title="We couldn't confirm the policy">
          The connection dropped before the server answered, so it may or may not have been added.{" "}
          <ReloadCheck>Look at the patient&apos;s policies, which have just been reloaded, before adding it again.</ReloadCheck>
        </Notice>
      </Dialog>
    );

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={policy ? `Change the ${policy.payer.name} policy` : "Add a policy"}
      size="md"
      dismissable={!isSubmitting && !toggling}
      confirmDiscard={isDirty}
      footer={
        <>
          {policy && (
            <Button
              variant={policy.is_active ? "quiet-danger" : "secondary"}
              onClick={toggle}
              loading={toggling}
              disabled={isSubmitting}
              sx={{ mr: "auto" }}
            >
              {policy.is_active ? "Deactivate" : "Make active again"}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting || toggling}>
            Cancel
          </Button>
          <Button type="submit" form="policy-form" variant="primary" loading={isSubmitting} disabled={(!!policy && !isDirty) || toggling}>
            {policy ? "Save policy" : "Add policy"}
          </Button>
        </>
      }
    >
      <Box component="form" id="policy-form" onSubmit={handleSubmit(onSubmit)} noValidate sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={top} />
        {can("claims:settle") && (
          <Box component="p" sx={{ m: 0, typography: "body2", color: "text.secondary" }}>
            Whoever sets a policy can&apos;t settle the claims made on it: someone else will have to record the payer&apos;s payments.
          </Box>
        )}
        {policy ? (
          <Box component="p" sx={{ m: 0, typography: "body2", color: "text.secondary" }}>
            Claims already made keep their amounts and member number. For another insurer or company, add a new policy.
          </Box>
        ) : payers.error ? (
          <ErrorNotice error={payers.error} onRetry={() => payers.refetch()} compact />
        ) : (
          <Field
            label="Insurer or company"
            htmlFor="pol-payer"
            error={errors.payer_id?.message}
            hint={payers.data?.length === 0 ? "None on record yet. An administrator adds them." : undefined}
            required
          >
            <Select {...fieldAria("pol-payer", errors.payer_id?.message)} disabled={!payers.data} {...register("payer_id")}>
              <option value="">{payers.data ? "Choose" : "Loading"}</option>
              {payers.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
          <Field label="Member number" htmlFor="pol-member" error={errors.member_number?.message} required>
            <Input {...fieldAria("pol-member", errors.member_number?.message)} maxLength={50} autoComplete="off" {...register("member_number")} />
          </Field>
          <Field label="Covers, in percent of each bill" htmlFor="pol-percent" error={errors.cover_percent?.message} required>
            <Input {...fieldAria("pol-percent", errors.cover_percent?.message)} inputMode="decimal" autoComplete="off" {...register("cover_percent")} />
          </Field>
          <Field label="Valid from" htmlFor="pol-from" error={errors.valid_from?.message} optional>
            <DateInput {...fieldAria("pol-from", errors.valid_from?.message)} {...register("valid_from")} />
          </Field>
          <Field label="Valid until" htmlFor="pol-until" error={errors.valid_until?.message} hint="The last day it covers." optional>
            <DateInput {...fieldAria("pol-until", errors.valid_until?.message, true)} {...register("valid_until")} />
          </Field>
        </Box>
      </Box>
    </Dialog>
  );
}
