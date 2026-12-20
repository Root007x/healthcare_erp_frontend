"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { Batch, Medicine } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  ActiveStatusMark,
  Button,
  Checkbox,
  DateInput,
  DateTimeText,
  DayText,
  Dialog,
  EmptyState,
  ErrorNotice,
  Field,
  FormError,
  Ident,
  Input,
  KeyValues,
  LoadingBlock,
  MoneyText,
  Notice,
  PageHeader,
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
import { applyServerErrors, changedFields } from "@/lib/forms";
import { useHospitalToday } from "@/lib/hooks";
import { medicineFormLabel, medicineForms } from "@/lib/labels";
import { normaliseAmount } from "@/lib/money";
import { addDays } from "@/lib/time";
import { fetchBatches, invalidateStock, medicineKeys, pharmacyKeys, useBatches, useMedicine } from "./api";
import {
  CATALOGUE_FIELDS,
  MEDICINE_FIELDS,
  makeMedicineSchema,
  medicineOriginal,
  medicineToForm,
  type MedicineFormInput,
  type MedicineFormOutput,
} from "./medicineForm";
import { ExpiryMark, MONEY_HINT, qty } from "./shared";
import Box from "@mui/material/Box";
import AddBoxRounded from "@mui/icons-material/AddBoxRounded";
import EditRounded from "@mui/icons-material/EditRounded";

export function MedicineDetailPage() {
  return (
    <Guard all={["medicines:read"]}>
      <Detail />
    </Guard>
  );
}

function Detail() {
  const { medicineId } = useParams<{ medicineId: string }>();
  const { can, canAny } = useAuth();
  const { data: medicine, error, refetch } = useMedicine(medicineId);
  const [editing, setEditing] = useState(false);

  if (error) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!medicine) return <LoadingBlock label="Opening the medicine" />;

  const canManage = can("medicines:manage");
  const canPrice = can("medicines:price");
  const editLabel = canManage
    ? "Edit details"
    : !canPrice
      ? "Over the counter"
      : medicine.unit_price === null
        ? "Set selling price"
        : "Change selling price";

  return (
    <>
      <PageHeader
        back={{ href: "/pharmacy/medicines", label: "Medicines" }}
        title={`${medicine.name}${medicine.strength ? ` ${medicine.strength}` : ""}`}
        description={[medicineFormLabel(medicine.form), medicine.generic_name].filter(Boolean).join(", ")}
        meta={!medicine.is_active && <ActiveStatusMark active={false} />}
        actions={
          canAny("medicines:manage", "medicines:price", "pharmacy:manage") && (
            <Button icon={<EditRounded sx={{ fontSize: 16 }} aria-hidden />} onClick={() => setEditing(true)}>
              {editLabel}
            </Button>
          )
        }
      />

      <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
        {medicine.unit_price === null && (
          <Notice tone="caution" title="No selling price yet">
            It can&apos;t be dispensed until a price is set.
            {canPrice
              ? " Set one with the button above."
              : " Ask someone with pricing permission (accounts or administration) to set it."}
          </Notice>
        )}
        {!medicine.is_active && (
          <Notice tone="info" title="This medicine is inactive">
            Doctors can&apos;t prescribe it. Its stock and history are kept.
          </Notice>
        )}

        <Section title="Details">
          <KeyValues
            columns={3}
            items={[
              { label: "Name", value: medicine.name },
              { label: "Generic name", value: medicine.generic_name },
              { label: "Drug class", value: medicine.drug_class },
              {
                label: "Over the counter",
                value: medicine.otc ? "Yes, sold without a prescription" : "No, prescription only",
              },
              { label: "Form", value: medicineFormLabel(medicine.form) },
              { label: "Strength", value: medicine.strength },
              {
                label: "Selling price per unit",
                value: medicine.unit_price === null ? null : <MoneyText amount={medicine.unit_price} />,
              },
              {
                label: "Reorder level",
                value: (
                  <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
                    {qty(medicine.reorder_level)} units
                  </Box>
                ),
              },
            ]}
          />
        </Section>

        {can("pharmacy:read") && <Batches medicine={medicine} />}
      </Box>

      {canAny("medicines:manage", "medicines:price", "pharmacy:manage") && (
        <EditMedicineDialog
          key={`${medicine.id}-${editing}`}
          medicine={medicine}
          open={editing}
          onOpenChange={setEditing}
          title={editLabel}
        />
      )}
    </>
  );
}

/* ------------------------------------------------------------------- edit */

function EditMedicineDialog({
  medicine,
  open,
  onOpenChange,
  title,
}: {
  medicine: Medicine;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
}) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const canManage = can("medicines:manage");
  const canPrice = can("medicines:price");
  const canOtc = can("pharmacy:manage");
  const [schema] = useState(() => makeMedicineSchema());
  const [topError, setTopError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<MedicineFormInput, unknown, MedicineFormOutput>({
    resolver: zodResolver(schema),
    defaultValues: medicineToForm(medicine),
  });

  const onSubmit = async (v: MedicineFormOutput) => {
    setTopError(null);
    // Send only what changed, and only what this user may change (guide 5.2, 6.10).
    const diff: Record<string, unknown> = changedFields(medicineOriginal(medicine), v);
    if (!canManage) CATALOGUE_FIELDS.forEach((k) => delete diff[k]);
    if (!canPrice) delete diff.unit_price;
    if (!canOtc) delete diff.otc;
    if ("unit_price" in diff && diff.unit_price === null) {
      setError("unit_price", {
        type: "manual",
        message: "A selling price can't be removed once set. Enter the new price.",
      });
      return;
    }
    if (Object.keys(diff).length === 0) {
      onOpenChange(false);
      toast("Nothing changed");
      return;
    }
    try {
      const updated = await api.patch<Medicine>(`/medicines/${medicine.id}`, diff);
      qc.setQueryData(medicineKeys.detail(medicine.id), updated);
      void qc.invalidateQueries({ queryKey: medicineKeys.all });
      void qc.invalidateQueries({ queryKey: pharmacyKeys.all });
      const onlyPrice = Object.keys(diff).length === 1 && "unit_price" in diff;
      toast.success(onlyPrice ? "Selling price saved" : "Medicine saved");
      onOpenChange(false);
    } catch (err) {
      // PATCH ends in the same state when repeated, so a network error is safe to resubmit.
      if (isApiError(err) && err.status === 409)
        void qc.invalidateQueries({ queryKey: medicineKeys.detail(medicine.id) });
      setTopError(applyServerErrors(err, setError, MEDICINE_FIELDS));
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={canManage ? "Only what you change is saved." : undefined}
      size="lg"
      dismissable={!isSubmitting}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form="medicine-edit-form" variant="primary" loading={isSubmitting}>
            Save changes
          </Button>
        </>
      }
    >
      <Box
        component="form"
        id="medicine-edit-form"
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        sx={{ "& > :not(:last-child)": { mb: 2 } }}
      >
        <FormError message={topError} />
        {canManage && (
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
            <Field label="Name" htmlFor="edit-name" error={errors.name?.message} required>
              <Input
                {...fieldAria("edit-name", errors.name?.message)}
                maxLength={150}
                autoComplete="off"
                {...register("name")}
              />
            </Field>
            <Field label="Generic name" htmlFor="edit-generic" error={errors.generic_name?.message} optional>
              <Input
                {...fieldAria("edit-generic", errors.generic_name?.message)}
                maxLength={150}
                autoComplete="off"
                {...register("generic_name")}
              />
            </Field>
            <Field
              label="Drug class"
              htmlFor="edit-class"
              error={errors.drug_class?.message}
              hint="Like Penicillins or NSAIDs. Prescribing checks it against the patient's allergies."
              optional
            >
              <Input
                {...fieldAria("edit-class", errors.drug_class?.message, true)}
                maxLength={100}
                autoComplete="off"
                {...register("drug_class")}
              />
            </Field>
            <Field label="Form" htmlFor="edit-form" error={errors.form?.message} required>
              <Select {...fieldAria("edit-form", errors.form?.message)} {...register("form")}>
                {medicineForms.map((f) => (
                  <option key={f} value={f}>
                    {medicineFormLabel(f)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Strength" htmlFor="edit-strength" error={errors.strength?.message} required>
              <Input
                {...fieldAria("edit-strength", errors.strength?.message)}
                maxLength={50}
                autoComplete="off"
                {...register("strength")}
              />
            </Field>
            <Field
              label="Reorder level"
              htmlFor="edit-reorder"
              error={errors.reorder_level?.message}
              hint="Usable units at or below this count as low stock."
              required
            >
              <Input
                {...fieldAria("edit-reorder", errors.reorder_level?.message, true)}
                inputMode="numeric"
                {...register("reorder_level")}
              />
            </Field>
            <Box sx={{ display: "flex", alignItems: "flex-end", pb: 1.25 }}>
              <Checkbox label="Active" hint="Inactive medicines can't be prescribed." {...register("is_active")} />
            </Box>
          </Box>
        )}
        {canOtc && (
          <Checkbox label="Sold over the counter" hint="The pharmacy counter may sell it without a prescription." {...register("otc")} />
        )}

        {canPrice ? (
          <Field
            label="Selling price per unit"
            htmlFor="edit-price"
            error={errors.unit_price?.message}
            hint={`${MONEY_HINT} Applies to what is dispensed from now on.`}
            sx={{ maxWidth: "320px" }}
          >
            <Input
              {...fieldAria("edit-price", errors.unit_price?.message, true)}
              inputMode="decimal"
              sx={{ fontVariantNumeric: "tabular-nums" }}
              autoFocus={!canManage}
              {...register("unit_price")}
            />
          </Field>
        ) : (
          <Box
            sx={{
              borderRadius: "4px",
              border: 1,
              borderColor: "divider",
              bgcolor: "background.default",
              px: 1.5,
              py: 1,
              fontSize: "0.875rem",
              lineHeight: "1.3rem",
            }}
          >
            <Box component="p" sx={{ color: "text.muted" }}>
              Selling price per unit
            </Box>
            <Box component="p" sx={{ mt: 0.25 }}>
              {medicine.unit_price === null ? (
                <Box component="span" sx={{ color: "warning.main" }}>
                  Not set
                </Box>
              ) : (
                <MoneyText amount={medicine.unit_price} />
              )}
            </Box>
            <Box component="p" sx={{ mt: 0.5, fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
              Only someone with pricing permission can change it.
            </Box>
          </Box>
        )}
      </Box>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- batches */

type Unconfirmed = { batchNumber: string; state: "checking" | "found" | "missing" | "failed" };

function Batches({ medicine }: { medicine: Medicine }) {
  const router = useRouter();
  const qc = useQueryClient();
  const { can } = useAuth();
  const today = useHospitalToday();
  const [includeEmpty, setIncludeEmpty] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState<Unconfirmed | null>(null);
  const { data, error, isPending, isFetching, refetch } = useBatches(medicine.id, includeEmpty);

  /** The delivery may or may not have been recorded: reload and look for it, never resend. */
  const checkAfterNetworkError = async (batchNumber: string) => {
    setUnconfirmed({ batchNumber, state: "checking" });
    invalidateStock(qc);
    try {
      const all = await qc.fetchQuery({
        queryKey: pharmacyKeys.batches(medicine.id, true),
        queryFn: ({ signal }) => fetchBatches(medicine.id, true, signal),
        staleTime: 0,
      });
      const found = all.some((b) => b.batch_number.trim().toLowerCase() === batchNumber.trim().toLowerCase());
      setUnconfirmed({ batchNumber, state: found ? "found" : "missing" });
    } catch {
      setUnconfirmed({ batchNumber, state: "failed" });
    }
  };

  return (
    <Section
      title="Batches"
      description="Earliest expiry first. Dispensing takes from the earliest-expiring usable batch."
      actions={
        <>
          <Checkbox
            label="Show empty batches"
            checked={includeEmpty}
            onChange={(e) => setIncludeEmpty(e.target.checked)}
          />
          {can("pharmacy:manage") && (
            <Button
              variant="primary"
              icon={<AddBoxRounded sx={{ fontSize: 16 }} aria-hidden />}
              onClick={() => setReceiving(true)}
            >
              Receive delivery
            </Button>
          )}
        </>
      }
    >
      {unconfirmed && <UnconfirmedDelivery u={unconfirmed} onDismiss={() => setUnconfirmed(null)} />}

      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Loading batches" />
      ) : data.length === 0 ? (
        <EmptyState title={includeEmpty ? "No batches received yet" : "No stock on hand"}>
          {includeEmpty
            ? "Deliveries you receive appear here."
            : "Batches that still hold units appear here. Tick “Show empty batches” to see the rest."}
        </EmptyState>
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          <Table>
            <THead>
              <tr>
                <TH>Batch</TH>
                <TH>Expiry date</TH>
                <TH>Status</TH>
                <TH align="right">On hand</TH>
                <TH align="right">Received</TH>
                <TH align="right">Unit cost</TH>
                <TH>Supplier</TH>
                <TH>Received on</TH>
              </tr>
            </THead>
            <TBody>
              {data.map((b) => (
                <TR
                  key={b.id}
                  muted={b.quantity_on_hand === 0}
                  onClick={() => router.push(`/pharmacy/batches/${b.id}`)}
                >
                  <TD>
                    <Box
                      component={Link}
                      href={`/pharmacy/batches/${b.id}`}
                      sx={{ "&:hover": { textDecoration: "underline" } }}
                    >
                      <Ident>{b.batch_number}</Ident>
                    </Box>
                  </TD>
                  <TD>
                    <DayText day={b.expiry_date} />
                  </TD>
                  <TD>
                    {b.quantity_on_hand === 0 ? (
                      <StatusMark tone="muted">Empty</StatusMark>
                    ) : (
                      <ExpiryMark expiryDate={b.expiry_date} today={today} />
                    )}
                  </TD>
                  <TD align="right">{qty(b.quantity_on_hand)}</TD>
                  <TD align="right">{qty(b.quantity_received)}</TD>
                  <TD align="right">
                    <MoneyText amount={b.unit_cost} />
                  </TD>
                  <TD sx={{ color: "text.secondary" }}>
                    {b.supplier ?? (
                      <Box component="span" sx={{ color: "text.muted" }}>
                        –
                      </Box>
                    )}
                  </TD>
                  <TD>
                    <DateTimeText iso={b.received_at} />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Box>
      )}

      {can("pharmacy:manage") && (
        <ReceiveDeliveryDialog
          key={String(receiving)}
          medicine={medicine}
          open={receiving}
          onOpenChange={setReceiving}
          onNetworkError={(batchNumber) => {
            setReceiving(false);
            void checkAfterNetworkError(batchNumber);
          }}
        />
      )}
    </Section>
  );
}

function UnconfirmedDelivery({ u, onDismiss }: { u: Unconfirmed; onDismiss: () => void }) {
  const dismiss = (
    <Button size="sm" variant="ghost" onClick={onDismiss}>
      Dismiss
    </Button>
  );
  const batch = <Ident>{u.batchNumber}</Ident>;
  if (u.state === "checking") {
    return (
      <Notice tone="caution" title="We couldn't confirm the delivery was recorded" sx={{ mb: 2 }}>
        Reloading the batch list to check for batch {batch}. Don&apos;t receive it again yet.
      </Notice>
    );
  }
  if (u.state === "found") {
    return (
      <Notice tone="calm" title="The delivery was recorded" sx={{ mb: 2 }} action={dismiss}>
        Batch {batch} is in the reloaded list. Check its quantity; don&apos;t receive it again.
      </Notice>
    );
  }
  if (u.state === "missing") {
    return (
      <Notice tone="caution" title="The delivery doesn't appear to be recorded" sx={{ mb: 2 }} action={dismiss}>
        Batch {batch} isn&apos;t in the reloaded list. Check the list below, then receive it again if it&apos;s still
        missing.
      </Notice>
    );
  }
  return (
    <Notice tone="alert" title="We couldn't confirm the delivery was recorded" sx={{ mb: 2 }} action={dismiss}>
      The batch list couldn&apos;t be reloaded either. Check the connection and reload the page, then look for batch{" "}
      {batch} before receiving it again.
    </Notice>
  );
}

/* ------------------------------------------------------------ receive */

function makeBatchSchema(today: string) {
  return z.object({
    batch_number: z
      .string()
      .trim()
      .min(1, "Enter the batch number from the pack.")
      .max(50, "Keep it under 50 characters."),
    expiry_date: z
      .string()
      .min(1, "Enter the expiry date.")
      .refine((v) => v > today, "The expiry date must be after today."),
    quantity: z
      .string()
      .trim()
      .refine(
        (v) => /^\d{1,7}$/.test(v) && Number(v) >= 1 && Number(v) <= 1_000_000,
        "A whole number of units from 1 to 1,000,000.",
      )
      .transform((v) => Number(v)),
    unit_cost: z
      .string()
      .trim()
      .refine((v) => v === "" || normaliseAmount(v) !== null, MONEY_HINT)
      .transform((v) => (v === "" ? null : normaliseAmount(v))),
    supplier: z
      .string()
      .trim()
      .max(200, "Keep it under 200 characters.")
      .transform((v) => (v === "" ? null : v)),
  });
}

type BatchInput = z.input<ReturnType<typeof makeBatchSchema>>;
type BatchOutput = z.output<ReturnType<typeof makeBatchSchema>>;
const BATCH_FIELDS = ["batch_number", "expiry_date", "quantity", "unit_cost", "supplier"] as const;

function ReceiveDeliveryDialog({
  medicine,
  open,
  onOpenChange,
  onNetworkError,
}: {
  medicine: Medicine;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onNetworkError: (batchNumber: string) => void;
}) {
  const qc = useQueryClient();
  const today = useHospitalToday();
  const [schema] = useState(() => makeBatchSchema(today));
  const [topError, setTopError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<BatchInput, unknown, BatchOutput>({
    resolver: zodResolver(schema),
    defaultValues: { batch_number: "", expiry_date: "", quantity: "", unit_cost: "", supplier: "" },
  });

  const onSubmit = async (v: BatchOutput) => {
    setTopError(null);
    const body: Record<string, unknown> = {
      batch_number: v.batch_number,
      expiry_date: v.expiry_date,
      quantity: v.quantity,
    };
    if (v.unit_cost) body.unit_cost = v.unit_cost;
    if (v.supplier) body.supplier = v.supplier;
    try {
      const batch = await api.post<Batch>(`/medicines/${medicine.id}/batches`, body);
      invalidateStock(qc);
      toast.success(`Delivery received: batch ${batch.batch_number}, ${qty(batch.quantity_received)} units`);
      onOpenChange(false);
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        onNetworkError(v.batch_number);
        return;
      }
      if (isApiError(err) && err.status === 409) {
        setError("batch_number", { type: "server", message: err.detail });
        return;
      }
      setTopError(applyServerErrors(err, setError, BATCH_FIELDS));
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Receive delivery"
      description={`${medicine.name}${medicine.strength ? ` ${medicine.strength}` : ""}, ${medicineFormLabel(medicine.form)}. One batch per delivery line.`}
      size="lg"
      dismissable={!isSubmitting}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Go back
          </Button>
          <Button type="submit" form="receive-form" variant="primary" loading={isSubmitting}>
            Receive delivery
          </Button>
        </>
      }
    >
      <Box
        component="form"
        id="receive-form"
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        sx={{ "& > :not(:last-child)": { mb: 2 } }}
      >
        <FormError message={topError} />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
          <Field
            label="Batch number"
            htmlFor="rcv-batch"
            error={errors.batch_number?.message}
            hint="Must be new for this medicine."
            required
          >
            <Input
              {...fieldAria("rcv-batch", errors.batch_number?.message, true)}
              maxLength={50}
              autoComplete="off"
              sx={{ fontFamily: "'Roboto Mono', ui-monospace, SFMono-Regular, monospace" }}
              autoFocus
              {...register("batch_number")}
            />
          </Field>
          <Field
            label="Expiry date"
            htmlFor="rcv-expiry"
            error={errors.expiry_date?.message}
            hint="After today."
            required
          >
            <DateInput
              {...fieldAria("rcv-expiry", errors.expiry_date?.message, true)}
              min={addDays(today, 1)}
              {...register("expiry_date")}
            />
          </Field>
          <Field label="Quantity (units)" htmlFor="rcv-qty" error={errors.quantity?.message} required>
            <Input
              {...fieldAria("rcv-qty", errors.quantity?.message)}
              inputMode="numeric"
              sx={{ fontVariantNumeric: "tabular-nums" }}
              {...register("quantity")}
            />
          </Field>
          <Field
            label="Unit cost"
            htmlFor="rcv-cost"
            error={errors.unit_cost?.message}
            hint="What the hospital paid per unit."
            optional
          >
            <Input
              {...fieldAria("rcv-cost", errors.unit_cost?.message, true)}
              inputMode="decimal"
              sx={{ fontVariantNumeric: "tabular-nums" }}
              {...register("unit_cost")}
            />
          </Field>
          <Field
            label="Supplier"
            htmlFor="rcv-supplier"
            error={errors.supplier?.message}
            optional
            sx={{ gridColumn: { sm: "span 2 / span 2" } }}
          >
            <Input {...fieldAria("rcv-supplier", errors.supplier?.message)} maxLength={200} {...register("supplier")} />
          </Field>
        </Box>
      </Box>
    </Dialog>
  );
}
