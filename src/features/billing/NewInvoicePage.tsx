"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useFieldArray, useForm, useWatch, type Control, type UseFormRegisterReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { Appointment, Invoice, Service, ServiceCategory } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  ErrorNotice,
  Field,
  FormError,
  IconButton,
  Ident,
  Input,
  LoadingBlock,
  MoneyText,
  Notice,
  PageHeader,
  PatientIdentity,
  SearchInput,
  Section,
  Select,
  Table,
  TBody,
  TD,
  Textarea,
  TextLink,
  TH,
  THead,
  TR,
  fieldAria,
} from "@/components/ui";
import { config } from "@/config";
import { applyServerErrors, preventEnterSubmit } from "@/lib/forms";
import { useDebounced, useSearchParamState } from "@/lib/hooks";
import { appointmentStatusLabel, options, serviceCategoryLabel } from "@/lib/labels";
import { fromCents, normaliseAmount, toCents } from "@/lib/money";
import { formatMoney, fromCents as centsToAmount } from "@/lib/money";
import { formatDay, formatTime } from "@/lib/time";
import {
  invalidateAfterMoney,
  useAppointmentCheck,
  useBillingPatient,
  useInvoices,
  usePatientAppointments,
  usePatientBalance,
  useServices,
} from "./api";
import { BillingPatientPicker } from "./BillingPatientPicker";
import { InvoiceTable } from "./InvoiceTable";
import { moneyField } from "@/lib/moneyFields";
import { UnconfirmedWrite } from "./UnconfirmedWrite";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";
import DeleteOutlineRounded from "@mui/icons-material/DeleteOutlineRounded";

const MAX_LINES = 50;
const MAX_TOTAL_CENTS = 999_999_999_999n; // 9,999,999,999.99 (guide 8)

/* ----------------------------------------------------------------- schema */

const lineSchema = z.object({
  service_id: z.string().min(1),
  code: z.string(),
  name: z.string(),
  price: z.string(),
  quantity: z
    .string()
    .trim()
    .regex(/^\d+$/, "Use a whole number.")
    .transform(Number)
    .refine((n) => n >= 1 && n <= 1000, "1 to 1000."),
});

const schema = z
  .object({
    appointment_id: z.string(),
    items: z
      .array(lineSchema)
      .min(1, "Add at least one service.")
      .max(MAX_LINES, `An invoice can have at most ${MAX_LINES} lines.`),
    discount_amount: moneyField(),
    discount_reason: z.string().trim().max(500, "Keep the reason under 500 characters."),
  })
  .superRefine((v, ctx) => {
    const subtotal = v.items.reduce((s, l) => s + toCents(l.price) * BigInt(l.quantity), 0n);
    const discount = v.discount_amount ? toCents(normaliseAmount(v.discount_amount)) : 0n;
    if (discount > 0n && v.discount_reason.length < 3) {
      ctx.addIssue({
        code: "custom",
        path: ["discount_reason"],
        message: "A discount needs a reason (at least 3 characters).",
      });
    }
    if (discount > subtotal) {
      ctx.addIssue({
        code: "custom",
        path: ["discount_amount"],
        message: "The discount can't be more than the subtotal.",
      });
    }
    if (subtotal - discount > MAX_TOTAL_CENTS) {
      ctx.addIssue({ code: "custom", path: ["items"], message: "The total is too large for one invoice. Split it." });
    }
  });

type FormInput = z.input<typeof schema>;
type FormOutput = z.output<typeof schema>;
const FIELDS = ["appointment_id", "items", "discount_amount", "discount_reason"] as const;

/* ------------------------------------------------------------------- page */

export function NewInvoicePage() {
  return (
    <Guard all={["billing:collect"]}>
      <NewInvoice />
    </Guard>
  );
}

function NewInvoice() {
  const [patientId, setPatientId] = useSearchParamState("patient");
  const [appointmentParam] = useSearchParamState("appointment");

  return (
    <>
      <PageHeader
        title="New invoice"
        back={
          patientId
            ? { href: `/billing?patient=${patientId}`, label: "Billing desk" }
            : { href: "/billing", label: "Billing desk" }
        }
        description="Prices come from the price list when issued. An issued invoice can't be edited."
      />
      {patientId ? (
        <InvoiceBuilder
          key={patientId}
          patientId={patientId}
          appointmentParam={appointmentParam}
          onChangePatient={() => setPatientId(null, { appointment: null })}
        />
      ) : (
        <Section title="Patient" sx={{ maxWidth: "768px" }}>
          <BillingPatientPicker
            autoFocus
            label="Find the patient to bill"
            onPick={(p) => setPatientId(p.id, { appointment: null })}
          />
        </Section>
      )}
    </>
  );
}

function InvoiceBuilder({
  patientId,
  appointmentParam,
  onChangePatient,
}: {
  patientId: string;
  appointmentParam: string;
  onChangePatient: () => void;
}) {
  const router = useRouter();
  const qc = useQueryClient();
  const { can } = useAuth();
  const canDiscount = can("billing:discount");
  const patient = useBillingPatient(patientId);
  // Without patients:read, who the patient is comes from one of their invoices (audit D3).
  const canReadPatients = can("patients:read");
  const fromInvoice = useInvoices({ patient_id: patientId, offset: 0, limit: 1 }, { enabled: !canReadPatients });
  const identity = patient.data ?? fromInvoice.data?.items[0]?.patient ?? null;
  const identityPending = canReadPatients ? patient.isPending : fromInvoice.isPending;
  const balance = usePatientBalance(patientId);
  const currency = balance.data?.currency ?? config.currency;
  const [topError, setTopError] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);

  const {
    control,
    register,
    handleSubmit,
    setError,
    setValue,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(schema),
    defaultValues: { appointment_id: "", items: [], discount_amount: "", discount_reason: "" },
  });
  const { fields, append, remove } = useFieldArray({ control, name: "items" });

  const addService = (s: Service) => {
    const lines = getValues("items");
    const at = lines.findIndex((l) => l.service_id === s.id);
    if (at >= 0) {
      const q = Math.min(1000, (Number(lines[at].quantity) || 0) + 1);
      setValue(`items.${at}.quantity`, String(q), { shouldValidate: true });
      toast(`${s.name}: quantity ${q}`);
      return;
    }
    if (lines.length >= MAX_LINES) {
      setError("items", { type: "max", message: `An invoice can have at most ${MAX_LINES} lines.` });
      return;
    }
    append({ service_id: s.id, code: s.code, name: s.name, price: s.price, quantity: "1" });
  };

  const onSubmit = async (v: FormOutput) => {
    setTopError(null);
    const discount = v.discount_amount ? normaliseAmount(v.discount_amount) : null;
    const body: Record<string, unknown> = {
      patient_id: patientId,
      appointment_id: v.appointment_id || undefined,
      items: v.items.map((l) => ({ service_id: l.service_id, quantity: l.quantity })),
    };
    if (canDiscount && discount && toCents(discount) > 0n) {
      body.discount_amount = discount;
      body.discount_reason = v.discount_reason;
    }
    try {
      const inv = await api.post<Invoice>("/invoices", body);
      invalidateAfterMoney(qc, inv.id);
      toast.success(`Invoice ${inv.number} issued`);
      router.push(`/billing/invoices/${inv.id}`);
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        // A repeated request would issue a second invoice (guide 9.3): stop and check first.
        invalidateAfterMoney(qc);
        setUnconfirmed(true);
        return;
      }
      setTopError(applyServerErrors(err, setError, FIELDS));
    }
  };

  const itemsError = errors.items?.message ?? errors.items?.root?.message;
  const blockedReason = unconfirmed
    ? "Check the invoices above before issuing again."
    : identity
      ? null
      : identityPending && !(canReadPatients ? patient.error : fromInvoice.error)
        ? "Loading the patient…"
        : "Can't show who this patient is. Open the invoice from the list instead.";
  // An invoice needs at least one line (guide 8); say so before the click, not after.
  const issueReason =
    blockedReason ?? (fields.length === 0 ? "Add at least one service from the price list to issue the invoice." : null);

  return (
    <form onSubmit={handleSubmit(onSubmit)} onKeyDown={preventEnterSubmit} noValidate>
      <Box
        sx={{ display: "grid", alignItems: "flex-start", gap: 2.5, gridTemplateColumns: { lg: "minmax(0,1fr) 20rem" } }}
      >
        <Box sx={{ minWidth: "0px", "& > :not(:last-child)": { mb: 2.5 } }}>
          {unconfirmed && <UnconfirmedInvoice patientId={patientId} onCheckedNone={() => setUnconfirmed(false)} />}

          <Section title="Patient">
            <Box
              sx={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "flex-end",
                justifyContent: "space-between",
                gap: 1.5,
              }}
            >
              <Box sx={{ minWidth: "0px" }}>
                {identity ? (
                  <>
                    <PatientIdentity patient={identity} />
                    {canReadPatients && (
                      <TextLink
                        href={`/patients/${patientId}`}
                        sx={{ mt: 0.5, display: "inline-block", fontSize: "0.875rem", lineHeight: "1.3rem" }}
                      >
                        Open the chart
                      </TextLink>
                    )}
                  </>
                ) : patient.error ? (
                  <ErrorNotice error={patient.error} onRetry={() => patient.refetch()} compact />
                ) : fromInvoice.error ? (
                  <ErrorNotice error={fromInvoice.error} onRetry={() => fromInvoice.refetch()} compact />
                ) : identityPending ? (
                  <LoadingBlock label="Loading the patient" sx={{ py: 1 }} />
                ) : (
                  <Notice tone="caution" title="Can't show who this patient is">
                    You can&apos;t search patients, and they have no invoice yet to take their name from. Open the
                    invoice from the list instead.
                  </Notice>
                )}
                {balance.data && toCents(balance.data.outstanding) > 0n && (
                  <Box
                    component="p"
                    sx={{ mt: 0.5, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}
                  >
                    Already owes <MoneyText amount={balance.data.outstanding} currency={currency} strong owed /> on{" "}
                    {balance.data.open_invoices.length} open invoice{balance.data.open_invoices.length === 1 ? "" : "s"}
                    .
                  </Box>
                )}
              </Box>
              <Button onClick={onChangePatient} disabled={isSubmitting}>
                Change patient
              </Button>
            </Box>
            <AppointmentPicker
              patientId={patientId}
              appointmentParam={appointmentParam}
              register={register("appointment_id")}
              error={errors.appointment_id?.message}
              setAppointment={(id) => setValue("appointment_id", id)}
            />
          </Section>

          <Section title="Lines" description={`1 to ${MAX_LINES} services. Quantities from 1 to 1000.`}>
            {fields.length === 0 ? (
              <Box component="p" sx={{ mb: 1.5, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
                No services yet. Find them in the price list below.
              </Box>
            ) : (
              <Table sx={{ mb: 1.5 }} label="Invoice lines">
                <THead>
                  <Box
                    component="tr"
                    sx={{
                      "@media (max-width:639.95px)": {
                        position: "absolute",
                        width: "1px",
                        height: "1px",
                        p: 0,
                        m: "-1px",
                        overflow: "hidden",
                        clip: "rect(0, 0, 0, 0)",
                        whiteSpace: "nowrap",
                        border: 0,
                      },
                    }}
                  >
                    <TH>Service</TH>
                    <TH align="right">Unit price</TH>
                    <TH align="right">Qty</TH>
                    <TH align="right">Line</TH>
                    <TH>
                      <Box
                        component="span"
                        sx={{
                          position: "absolute",
                          width: "1px",
                          height: "1px",
                          p: 0,
                          m: "-1px",
                          overflow: "hidden",
                          clip: "rect(0, 0, 0, 0)",
                          whiteSpace: "nowrap",
                          border: 0,
                        }}
                      >
                        Remove
                      </Box>
                    </TH>
                  </Box>
                </THead>
                <TBody>
                  {fields.map((f, i) => {
                    const qErr = errors.items?.[i]?.quantity?.message ?? errors.items?.[i]?.service_id?.message;
                    return (
                      <TR
                        key={f.id}
                        sx={{
                          "@media (max-width:639.95px)": {
                            display: "grid",
                            gridTemplateColumns: "minmax(0,1fr) auto auto auto",
                            alignItems: "flex-start",
                            columnGap: 1.5,
                          },
                        }}
                      >
                        <TD sx={{ "@media (max-width:639.95px)": { gridColumn: "span 4 / span 4", pb: 0 } }}>
                          <Box component="span" sx={{ fontWeight: 500 }}>
                            {f.name}
                          </Box>
                          <Box component="span" sx={{ ml: 1, color: "text.muted" }}>
                            <Ident>{f.code}</Ident>
                          </Box>
                        </TD>
                        <TD align="right" sx={{ "@media (max-width:639.95px)": { pl: 0, textAlign: "left" } }}>
                          <MoneyText amount={f.price} currency={currency} />
                          <Box component="span" sx={{ color: "text.muted", display: { sm: "none" } }}>
                            {" "}
                            each
                          </Box>
                        </TD>
                        <TD align="right" sx={{ py: 0.75, "@media (max-width:639.95px)": { px: 0 } }}>
                          <Box
                            component="label"
                            htmlFor={`qty-${i}`}
                            sx={{
                              position: "absolute",
                              width: "1px",
                              height: "1px",
                              p: 0,
                              m: "-1px",
                              overflow: "hidden",
                              clip: "rect(0, 0, 0, 0)",
                              whiteSpace: "nowrap",
                              border: 0,
                            }}
                          >
                            Quantity of {f.name}
                          </Box>
                          <Input
                            {...fieldAria(`qty-${i}`, qErr)}
                            inputMode="numeric"
                            sx={{
                              ml: "auto",
                              height: "32px",
                              // A compact row control: the input's own padding fits the 32px box.
                              "& input": { py: 0.5 },
                              width: "80px",
                              textAlign: "right",
                              fontVariantNumeric: "tabular-nums",
                            }}
                            {...register(`items.${i}.quantity`)}
                          />
                          {qErr && (
                            <Box
                              component="p"
                              id={`qty-${i}-error`}
                              role="alert"
                              sx={{ mt: 0.5, fontSize: "0.78rem", lineHeight: "1.1rem", color: "error.main" }}
                            >
                              {qErr}
                            </Box>
                          )}
                        </TD>
                        <TD align="right" sx={{ "@media (max-width:639.95px)": { px: 0 } }}>
                          <LineAmount control={control} index={i} currency={currency} />
                        </TD>
                        <TD align="right" sx={{ py: 0.5, "@media (max-width:639.95px)": { pr: 0 } }}>
                          <IconButton
                            label={`Remove ${f.name}`}
                            onClick={() => remove(i)}
                            sx={{ width: "32px", height: "32px" }}
                          >
                            <DeleteOutlineRounded sx={{ fontSize: 16 }} aria-hidden />
                          </IconButton>
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            )}
            {itemsError && (
              <Box
                component="p"
                role="alert"
                sx={{ mb: 1.5, fontSize: "0.875rem", lineHeight: "1.3rem", color: "error.main" }}
              >
                {itemsError}
              </Box>
            )}
            <ServicePicker onAdd={addService} currency={currency} />
          </Section>

          {canDiscount && (
            <Section title="Discount" description="At most the subtotal.">
              <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "12rem minmax(0,1fr)" } }}>
                <Field
                  label={`Amount (${currency})`}
                  htmlFor="discount_amount"
                  error={errors.discount_amount?.message}
                  optional
                >
                  <Input
                    {...fieldAria("discount_amount", errors.discount_amount?.message)}
                    inputMode="decimal"
                    autoComplete="off"
                    sx={{ fontVariantNumeric: "tabular-nums" }}
                    {...register("discount_amount")}
                  />
                </Field>
                <Field
                  label="Reason"
                  htmlFor="discount_reason"
                  error={errors.discount_reason?.message}
                  hint="Needed when there's a discount."
                >
                  <Textarea
                    {...fieldAria("discount_reason", errors.discount_reason?.message, true)}
                    rows={2}
                    maxLength={500}
                    {...register("discount_reason")}
                  />
                </Field>
              </Box>
            </Section>
          )}
        </Box>

        <Box
          component="aside"
          sx={{ "& > :not(:last-child)": { mb: 1.5 }, position: { lg: "sticky" }, top: { lg: "16px" } }}
        >
          <Section title="Preview" description="Final figures come from the server.">
            <Preview control={control} currency={currency} showDiscount={canDiscount} />
          </Section>
          <FormError message={topError} />
          <Button
            type="submit"
            variant="primary"
            size="lg"
            sx={{ width: "100%" }}
            loading={isSubmitting}
            disabledReason={issueReason}
          >
            Issue invoice
          </Button>
          {issueReason && !isSubmitting && (
            <Box component="p" sx={{ fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
              {issueReason}
            </Box>
          )}
        </Box>
      </Box>
    </form>
  );
}

/* -------------------------------------------------------------- preview */

function lineCents(price: string, quantity: string): bigint | null {
  if (!/^\d+$/.test(quantity.trim())) return null;
  return toCents(price) * BigInt(quantity.trim());
}

function LineAmount({
  control,
  index,
  currency,
}: {
  control: Control<FormInput, unknown, FormOutput>;
  index: number;
  currency: string;
}) {
  const line = useWatch({ control, name: `items.${index}` });
  const cents = line ? lineCents(line.price, line.quantity) : null;
  if (cents === null)
    return (
      <Box component="span" sx={{ color: "text.muted" }}>
        –
      </Box>
    );
  return <MoneyText amount={fromCents(cents)} currency={currency} />;
}

function Preview({
  control,
  currency,
  showDiscount,
}: {
  control: Control<FormInput, unknown, FormOutput>;
  currency: string;
  showDiscount: boolean;
}) {
  const items = useWatch({ control, name: "items" });
  const discountRaw = useWatch({ control, name: "discount_amount" }) ?? "";

  let subtotal = 0n;
  let valid = true;
  for (const l of items ?? []) {
    const c = lineCents(l.price, l.quantity);
    if (c === null) valid = false;
    else subtotal += c;
  }
  const lineCount = items?.length ?? 0;

  const normalised = discountRaw.trim() ? normaliseAmount(discountRaw) : "0.00";
  const discount = showDiscount && normalised ? toCents(normalised) : 0n;
  const total = subtotal - discount;
  const row = { display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 1.5, py: 0.5 } as const;

  return (
    <Box component="dl" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem" }}>
      <Box sx={row}>
        <Box component="dt" sx={{ color: "text.secondary" }}>
          {lineCount} line{lineCount === 1 ? "" : "s"}, subtotal
        </Box>
        <dd>
          <MoneyText amount={fromCents(subtotal)} currency={currency} />
        </dd>
      </Box>
      {showDiscount && discount > 0n && (
        <Box sx={row}>
          <Box component="dt" sx={{ color: "text.secondary" }}>
            Discount
          </Box>
          <Box component="dd" sx={{ fontVariantNumeric: "tabular-nums" }}>
            <span aria-hidden>−</span>
            <Box
              component="span"
              sx={{
                position: "absolute",
                width: "1px",
                height: "1px",
                p: 0,
                m: "-1px",
                overflow: "hidden",
                clip: "rect(0, 0, 0, 0)",
                whiteSpace: "nowrap",
                border: 0,
              }}
            >
              minus{" "}
            </Box>
            <MoneyText amount={fromCents(discount)} currency={currency} />
          </Box>
        </Box>
      )}
      <Box sx={{ ...row, borderTop: 1, borderColor: "outline.strong", pt: 1 }}>
        <Box component="dt" sx={{ fontWeight: 500 }}>
          Total (preview)
        </Box>
        <dd>
          {total < 0n ? (
            <Box component="span" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "error.main" }}>
              Discount is more than the subtotal
            </Box>
          ) : (
            <MoneyText
              amount={fromCents(total)}
              currency={currency}
              sx={{ fontSize: "1.075rem", lineHeight: "1.5rem", fontWeight: 500 }}
            />
          )}
        </dd>
      </Box>
      <Box
        component="p"
        role="status"
        sx={{
          position: "absolute",
          width: "1px",
          height: "1px",
          p: 0,
          m: "-1px",
          overflow: "hidden",
          clip: "rect(0, 0, 0, 0)",
          whiteSpace: "nowrap",
          border: 0,
        }}
      >
        {lineCount > 0 && total >= 0n ? `Total ${formatMoney(centsToAmount(total), currency)}` : ""}
      </Box>
      {!valid && (
        <Box component="p" sx={{ mt: 0.5, fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
          Lines with an invalid quantity aren&apos;t counted.
        </Box>
      )}
      {showDiscount && discountRaw.trim() && !normalised && (
        <Box component="p" sx={{ mt: 0.5, fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
          The discount isn&apos;t a valid amount yet, so it isn&apos;t counted.
        </Box>
      )}
    </Box>
  );
}

/* ---------------------------------------------------------- appointment */

function appointmentLabel(a: Appointment) {
  const when = a.start_at ? `${formatDay(a.queue_date)} ${formatTime(a.start_at)}` : formatDay(a.queue_date);
  return `${when} · ${a.doctor.full_name} · ${a.department.name} · ${appointmentStatusLabel[a.status]}`;
}

function AppointmentPicker({
  patientId,
  appointmentParam,
  register,
  error,
  setAppointment,
}: {
  patientId: string;
  appointmentParam: string;
  register: UseFormRegisterReturn<"appointment_id">;
  error?: string;
  setAppointment: (id: string) => void;
}) {
  const { can } = useAuth();
  const list = usePatientAppointments(patientId);
  const check = useAppointmentCheck(appointmentParam || undefined);
  const preset = check.data;
  const presetOk = !!preset && preset.patient.id === patientId;
  const presetWrong = !!preset && preset.patient.id !== patientId;

  // Preselect the visit from ?appointment= once we know it belongs to this patient.
  useEffect(() => {
    if (presetOk && preset) setAppointment(preset.id);
  }, [presetOk, preset, setAppointment]);

  if (!can("appointments:read")) {
    return (
      <Box component="p" sx={{ mt: 2, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
        Linking the invoice to a visit needs the permission appointments:read. It can be issued without one.
      </Box>
    );
  }

  const items = list.data ?? [];
  const merged = presetOk && preset && !items.some((a) => a.id === preset.id) ? [preset, ...items] : items;

  return (
    <Box sx={{ mt: 2, maxWidth: "576px" }}>
      {presetWrong && (
        <Notice tone="caution" sx={{ mb: 1.5 }} title="That visit belongs to another patient">
          It hasn&apos;t been attached. Choose one of this patient&apos;s visits, or none.
        </Notice>
      )}
      {list.error ? (
        <ErrorNotice error={list.error} onRetry={() => list.refetch()} compact />
      ) : (
        <Field
          label="Visit"
          htmlFor="appointment_id"
          error={error}
          hint={list.isPending ? "Loading this patient's visits" : "Only this patient's recent visits are listed."}
          optional
        >
          <Select {...fieldAria("appointment_id", error, true)} {...register} disabled={list.isPending}>
            <option value="">Not linked to a visit</option>
            {merged.map((a) => (
              <option key={a.id} value={a.id}>
                {appointmentLabel(a)}
              </option>
            ))}
          </Select>
        </Field>
      )}
    </Box>
  );
}

/* --------------------------------------------------------- service picker */

const CATEGORIES = options(serviceCategoryLabel);

function ServicePicker({ onAdd, currency }: { onAdd: (s: Service) => void; currency: string }) {
  const { can } = useAuth();
  const [draft, setDraft] = useState("");
  const [category, setCategory] = useState<ServiceCategory | "">("");
  const search = useDebounced(draft.trim(), 250);
  const { data, error, isPending, isFetching, refetch } = useServices({ search, category, limit: 12 });

  if (!can("services:read")) {
    return (
      <Notice tone="caution" title="You can't see the price list">
        Adding services needs the permission services:read. Ask an administrator.
      </Notice>
    );
  }

  return (
    <Box sx={{ borderRadius: "4px", border: 1, borderColor: "divider", bgcolor: "background.default", p: 1.5 }}>
      <Box component="p" sx={{ mb: 1, fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500 }}>
        Add from the price list
      </Box>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
        <SearchInput
          label="Search services"
          value={draft}
          onChange={setDraft}
          placeholder="Name or code"
          sx={{ minWidth: "224px", flex: 1 }}
        />
        <Box
          component="label"
          htmlFor="svc-category"
          sx={{
            position: "absolute",
            width: "1px",
            height: "1px",
            p: 0,
            m: "-1px",
            overflow: "hidden",
            clip: "rect(0, 0, 0, 0)",
            whiteSpace: "nowrap",
            border: 0,
          }}
        >
          Category
        </Box>
        <Select
          id="svc-category"
          value={category}
          onChange={(e) => setCategory(e.target.value as ServiceCategory | "")}
          sx={{ width: "176px" }}
        >
          <option value="">Every category</option>
          {CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </Select>
      </Box>
      <Box sx={{ mt: 1 }}>
        {error ? (
          <ErrorNotice error={error} onRetry={() => refetch()} compact />
        ) : isPending ? (
          <LoadingBlock label="Loading the price list" sx={{ py: 2 }} />
        ) : data.items.length === 0 ? (
          <Box component="p" sx={{ py: 1.5, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
            No active service matches.
          </Box>
        ) : (
          <Box component="ul" sx={{ opacity: isFetching ? 0.7 : 1 }} aria-label="Services">
            {data.items.map((s) => (
              <Box
                component="li"
                key={s.id}
                sx={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  columnGap: 1.5,
                  rowGap: 0.5,
                  borderBottom: 1,
                  borderColor: "divider",
                  py: 0.75,
                  "&:last-of-type": { borderBottom: 0 },
                }}
              >
                <Ident sx={{ width: "112px", flexShrink: 0, color: "text.secondary" }}>{s.code}</Ident>
                <Box component="span" sx={{ minWidth: "0px", flex: 1 }}>
                  <Box component="span" sx={{ fontWeight: 500 }}>
                    {s.name}
                  </Box>
                  <Box component="span" sx={{ ml: 1, fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
                    {serviceCategoryLabel[s.category]}
                    {s.doctor ? ` · ${s.doctor.full_name}` : ""}
                  </Box>
                </Box>
                <MoneyText amount={s.price} currency={currency} />
                <Button
                  size="sm"
                  icon={<AddRounded sx={{ fontSize: 16 }} />}
                  onClick={() => onAdd(s)}
                  aria-label={`Add ${s.name}`}
                >
                  Add
                </Button>
              </Box>
            ))}
            {data.total > data.items.length && (
              <Box component="li" sx={{ pt: 1, fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
                Showing {data.items.length} of {data.total}. Search to narrow it down.
              </Box>
            )}
          </Box>
        )}
      </Box>
    </Box>
  );
}

/* ------------------------------------------------- lost response check */

/**
 * After a lost response the invoice may exist. Show the patient's newest invoices so the
 * cashier can check before issuing again (guide 9.3).
 */
function UnconfirmedInvoice({ patientId, onCheckedNone }: { patientId: string; onCheckedNone: () => void }) {
  const { data, error, isFetching, refetch } = useInvoices({ patient_id: patientId, offset: 0, limit: 5 });
  return (
    <Section>
      <UnconfirmedWrite
        title="We couldn't confirm the invoice was issued"
        reloadError={error && !data ? error : null}
        checking={!data}
        checkingLabel="Loading their invoices"
        onReload={() => refetch()}
        reloading={isFetching}
        record={
          <div>
            <Box component="p" sx={{ mb: 1, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
              This patient&apos;s newest invoices:
            </Box>
            {data && data.items.length === 0 ? (
              <Box component="p" sx={{ py: 1, fontSize: "0.875rem", lineHeight: "1.3rem" }}>
                This patient has no invoices.
              </Box>
            ) : data ? (
              <InvoiceTable rows={data.items} showPatient={false} dense label="Newest invoices" />
            ) : null}
          </div>
        }
        actions={
          <>
            <Box
              component="span"
              sx={{ mr: "auto", fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}
            >
              If one of these, issued just now, has the same lines, it was issued: open it.
            </Box>
            <Button size="sm" onClick={onCheckedNone} disabled={!data}>
              None of these is it
            </Button>
          </>
        }
      >
        The connection dropped before the server answered, so the invoice may have been created. Issuing again could
        bill the patient twice. Check this patient&apos;s newest invoices first.
      </UnconfirmedWrite>
    </Section>
  );
}
