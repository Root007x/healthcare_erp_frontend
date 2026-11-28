"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useFieldArray, useForm, useWatch, type Control, type UseFormRegisterReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { api, isApiError } from "@/api/client";
import type { Appointment, Service, ServiceCategory } from "@/api/types";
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
  TH,
  THead,
  TR,
  Textarea,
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
  type BillingInvoice,
} from "./api";
import { BillingPatientPicker } from "./BillingPatientPicker";
import { InvoiceTable } from "./InvoiceTable";
import { moneyField } from "./moneyFields";
import { UnconfirmedWrite } from "./UnconfirmedWrite";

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
      ctx.addIssue({ code: "custom", path: ["discount_reason"], message: "A discount needs a reason (at least 3 characters)." });
    }
    if (discount > subtotal) {
      ctx.addIssue({ code: "custom", path: ["discount_amount"], message: "The discount can't be more than the subtotal." });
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
        back={patientId ? { href: `/billing?patient=${patientId}`, label: "Billing desk" } : { href: "/billing", label: "Billing desk" }}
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
        <Section title="Patient" className="max-w-3xl">
          <BillingPatientPicker autoFocus label="Find the patient to bill" onPick={(p) => setPatientId(p.id, { appointment: null })} />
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
      const inv = await api.post<BillingInvoice>("/invoices", body);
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
  const issueReason = unconfirmed
    ? "Check the invoices above before issuing again."
    : identity
      ? null
      : identityPending && !(canReadPatients ? patient.error : fromInvoice.error)
        ? "Loading the patient…"
        : "Can't show who this patient is. Open the invoice from the list instead.";

  return (
    <form onSubmit={handleSubmit(onSubmit)} onKeyDown={preventEnterSubmit} noValidate>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-5">
          {unconfirmed && (
            <UnconfirmedInvoice patientId={patientId} onCheckedNone={() => setUnconfirmed(false)} />
          )}

          <Section title="Patient">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="min-w-0">
                {identity ? (
                  <>
                    <PatientIdentity patient={identity} />
                    {canReadPatients && (
                      <Link href={`/patients/${patientId}`} className="mt-1 inline-block text-sm text-ink-2 hover:text-ink hover:underline">
                        Open the chart
                      </Link>
                    )}
                  </>
                ) : patient.error ? (
                  <ErrorNotice error={patient.error} onRetry={() => patient.refetch()} compact />
                ) : fromInvoice.error ? (
                  <ErrorNotice error={fromInvoice.error} onRetry={() => fromInvoice.refetch()} compact />
                ) : identityPending ? (
                  <LoadingBlock label="Loading the patient" className="py-2" />
                ) : (
                  <Notice tone="caution" title="Can't show who this patient is">
                    You can&apos;t search patients, and they have no invoice yet to take their name from. Open the
                    invoice from the list instead.
                  </Notice>
                )}
                {balance.data && toCents(balance.data.outstanding) > 0n && (
                  <p className="mt-1 text-sm text-ink-2">
                    Already owes <MoneyText amount={balance.data.outstanding} currency={currency} strong /> on{" "}
                    {balance.data.open_invoices.length} open invoice{balance.data.open_invoices.length === 1 ? "" : "s"}.
                  </p>
                )}
              </div>
              <Button onClick={onChangePatient} disabled={isSubmitting}>
                Change patient
              </Button>
            </div>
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
              <p className="mb-3 text-sm text-ink-2">No services yet. Find them in the price list below.</p>
            ) : (
              <Table className="mb-3" label="Invoice lines">
                <THead>
                  <tr className="max-sm:sr-only">
                    <TH>Service</TH>
                    <TH align="right">Unit price</TH>
                    <TH align="right">Qty</TH>
                    <TH align="right">Line</TH>
                    <TH>
                      <span className="sr-only">Remove</span>
                    </TH>
                  </tr>
                </THead>
                <TBody>
                  {fields.map((f, i) => {
                    const qErr = errors.items?.[i]?.quantity?.message ?? errors.items?.[i]?.service_id?.message;
                    return (
                      <TR
                        key={f.id}
                        className="max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto_auto_auto] max-sm:items-start max-sm:gap-x-3"
                      >
                        <TD className="max-sm:col-span-4 max-sm:pb-0">
                          <span className="font-semibold">{f.name}</span>
                          <span className="ml-2 text-ink-3">
                            <Ident>{f.code}</Ident>
                          </span>
                        </TD>
                        <TD align="right" className="max-sm:pl-0 max-sm:text-left">
                          <MoneyText amount={f.price} currency={currency} />
                          <span className="text-ink-3 sm:hidden"> each</span>
                        </TD>
                        <TD align="right" className="py-1.5 max-sm:px-0">
                          <label htmlFor={`qty-${i}`} className="sr-only">
                            Quantity of {f.name}
                          </label>
                          <Input
                            {...fieldAria(`qty-${i}`, qErr)}
                            inputMode="numeric"
                            className="ml-auto h-8 w-20 text-right tabular"
                            {...register(`items.${i}.quantity`)}
                          />
                          {qErr && (
                            <p id={`qty-${i}-error`} role="alert" className="mt-1 text-xs text-alert">
                              {qErr}
                            </p>
                          )}
                        </TD>
                        <TD align="right" className="max-sm:px-0">
                          <LineAmount control={control} index={i} currency={currency} />
                        </TD>
                        <TD align="right" className="py-1 max-sm:pr-0">
                          <IconButton label={`Remove ${f.name}`} onClick={() => remove(i)} className="size-8">
                            <Trash2 className="size-4" aria-hidden />
                          </IconButton>
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            )}
            {itemsError && (
              <p role="alert" className="mb-3 text-sm text-alert">
                {itemsError}
              </p>
            )}
            <ServicePicker onAdd={addService} currency={currency} />
          </Section>

          {canDiscount && (
            <Section title="Discount" description="At most the subtotal.">
              <div className="grid gap-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
                <Field label={`Amount (${currency})`} htmlFor="discount_amount" error={errors.discount_amount?.message} optional>
                  <Input
                    {...fieldAria("discount_amount", errors.discount_amount?.message)}
                    inputMode="decimal"
                    autoComplete="off"
                    className="tabular"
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
              </div>
            </Section>
          )}
        </div>

        <aside className="space-y-3 lg:sticky lg:top-4">
          <Section title="Preview" description="Final figures come from the server.">
            <Preview control={control} currency={currency} showDiscount={canDiscount} />
          </Section>
          <FormError message={topError} />
          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="w-full"
            loading={isSubmitting}
            disabledReason={issueReason}
          >
            Issue invoice
          </Button>
        </aside>
      </div>
    </form>
  );
}

/* -------------------------------------------------------------- preview */

function lineCents(price: string, quantity: string): bigint | null {
  if (!/^\d+$/.test(quantity.trim())) return null;
  return toCents(price) * BigInt(quantity.trim());
}

function LineAmount({ control, index, currency }: { control: Control<FormInput, unknown, FormOutput>; index: number; currency: string }) {
  const line = useWatch({ control, name: `items.${index}` });
  const cents = line ? lineCents(line.price, line.quantity) : null;
  if (cents === null) return <span className="text-ink-3">–</span>;
  return <MoneyText amount={fromCents(cents)} currency={currency} />;
}

function Preview({ control, currency, showDiscount }: { control: Control<FormInput, unknown, FormOutput>; currency: string; showDiscount: boolean }) {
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
  const row = "flex items-baseline justify-between gap-3 py-1";

  return (
    <dl className="text-sm">
      <div className={row}>
        <dt className="text-ink-2">
          {lineCount} line{lineCount === 1 ? "" : "s"}, subtotal
        </dt>
        <dd>
          <MoneyText amount={fromCents(subtotal)} currency={currency} />
        </dd>
      </div>
      {showDiscount && discount > 0n && (
        <div className={row}>
          <dt className="text-ink-2">Discount</dt>
          <dd className="tabular">
            <span aria-hidden>−</span>
            <span className="sr-only">minus </span>
            <MoneyText amount={fromCents(discount)} currency={currency} />
          </dd>
        </div>
      )}
      <div className={`${row} border-t border-rule-strong pt-2`}>
        <dt className="font-semibold">Total (preview)</dt>
        <dd>
          {total < 0n ? (
            <span className="text-sm text-alert">Discount is more than the subtotal</span>
          ) : (
            <MoneyText amount={fromCents(total)} currency={currency} className="text-lg font-semibold" />
          )}
        </dd>
      </div>
      <p role="status" className="sr-only">
        {lineCount > 0 && total >= 0n ? `Total ${formatMoney(centsToAmount(total), currency)}` : ""}
      </p>
      {!valid && <p className="mt-1 text-xs text-ink-3">Lines with an invalid quantity aren&apos;t counted.</p>}
      {showDiscount && discountRaw.trim() && !normalised && (
        <p className="mt-1 text-xs text-ink-3">The discount isn&apos;t a valid amount yet, so it isn&apos;t counted.</p>
      )}
    </dl>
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
      <p className="mt-4 text-sm text-ink-3">
        Linking the invoice to a visit needs the permission appointments:read. It can be issued without one.
      </p>
    );
  }

  const items = list.data ?? [];
  const merged = presetOk && preset && !items.some((a) => a.id === preset.id) ? [preset, ...items] : items;

  return (
    <div className="mt-4 max-w-xl">
      {presetWrong && (
        <Notice tone="caution" className="mb-3" title="That visit belongs to another patient">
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
    </div>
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
    <div className="rounded-md border border-rule bg-paper p-3">
      <p className="mb-2 text-sm font-semibold">Add from the price list</p>
      <div className="flex flex-wrap gap-2">
        <SearchInput label="Search services" value={draft} onChange={setDraft} placeholder="Name or code" className="min-w-56 flex-1" />
        <label htmlFor="svc-category" className="sr-only">
          Category
        </label>
        <Select
          id="svc-category"
          value={category}
          onChange={(e) => setCategory(e.target.value as ServiceCategory | "")}
          className="w-44"
        >
          <option value="">Every category</option>
          {CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </Select>
      </div>
      <div className="mt-2">
        {error ? (
          <ErrorNotice error={error} onRetry={() => refetch()} compact />
        ) : isPending ? (
          <LoadingBlock label="Loading the price list" className="py-4" />
        ) : data.items.length === 0 ? (
          <p className="py-3 text-sm text-ink-2">No active service matches.</p>
        ) : (
          <ul className={isFetching ? "opacity-70" : undefined} aria-label="Services">
            {data.items.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-rule py-1.5 last:border-b-0">
                <Ident className="w-28 shrink-0 text-ink-2">{s.code}</Ident>
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{s.name}</span>
                  <span className="ml-2 text-xs text-ink-3">
                    {serviceCategoryLabel[s.category]}
                    {s.doctor ? ` · ${s.doctor.full_name}` : ""}
                  </span>
                </span>
                <MoneyText amount={s.price} currency={currency} />
                <Button size="sm" icon={<Plus className="size-4" />} onClick={() => onAdd(s)} aria-label={`Add ${s.name}`}>
                  Add
                </Button>
              </li>
            ))}
            {data.total > data.items.length && (
              <li className="pt-2 text-xs text-ink-3">
                Showing {data.items.length} of {data.total}. Search to narrow it down.
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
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
            <p className="mb-2 text-sm text-ink-2">This patient&apos;s newest invoices:</p>
            {data && data.items.length === 0 ? (
              <p className="py-2 text-sm">This patient has no invoices.</p>
            ) : data ? (
              <InvoiceTable rows={data.items} showPatient={false} dense label="Newest invoices" />
            ) : null}
          </div>
        }
        actions={
          <>
            <span className="mr-auto text-sm text-ink-2">
              If one of these, issued just now, has the same lines, it was issued: open it.
            </span>
            <Button size="sm" onClick={onCheckedNone} disabled={!data}>
              None of these is it
            </Button>
          </>
        }
      >
        The connection dropped before the server answered, so the invoice may have been created. Issuing again could bill
        the patient twice. Check this patient&apos;s newest invoices first.
      </UnconfirmedWrite>
    </Section>
  );
}
