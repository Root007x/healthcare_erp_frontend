"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { Medicine, MedicineForm } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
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
  Pagination,
  SearchInput,
  Select,
  ActiveStatusMark,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Toolbar,
  fieldAria,
} from "@/components/ui";
import { applyServerErrors } from "@/lib/forms";
import { useDebounced, useOffset, useSearchParamState } from "@/lib/hooks";
import { medicineFormLabel, medicineForms } from "@/lib/labels";
import { medicineKeys, useMedicines } from "./api";
import { MedicineName, qty } from "./shared";
import { makeMedicineSchema, MEDICINE_FIELDS, type MedicineFormInput, type MedicineFormOutput } from "./medicineForm";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";

const LIMIT = 25;

export function MedicinesPage() {
  return (
    <Guard all={["medicines:read"]}>
      <Catalogue />
    </Guard>
  );
}

function Catalogue() {
  const router = useRouter();
  const { can } = useAuth();
  const [q, setQ] = useSearchParamState("q");
  const [form, setForm] = useSearchParamState("form");
  const [inactive, setInactive] = useSearchParamState("inactive");
  const [offset, setOffset] = useOffset();
  const [draft, setDraft] = useState(q);
  const search = useDebounced(draft.trim(), 300);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (search !== q) setQ(search, { offset: null });
  }, [search, q, setQ]);

  const includeInactive = inactive === "1";
  const { data, error, isPending, isFetching, refetch } = useMedicines({
    search: q,
    form,
    includeInactive,
    offset,
    limit: LIMIT,
  });
  const filtered = !!q || !!form;

  return (
    <>
      <PageHeader
        title="Medicines"
        description="The catalogue doctors prescribe from. A medicine needs a selling price before it can be dispensed."
        actions={
          can("medicines:manage") && (
            <Button
              variant="primary"
              icon={<AddRounded sx={{ fontSize: 16 }} aria-hidden />}
              onClick={() => setAdding(true)}
            >
              Add medicine
            </Button>
          )
        }
      />

      <Toolbar>
        <SearchInput
          label="Search medicines"
          value={draft}
          onChange={setDraft}
          placeholder="Name or generic name"
          sx={{ width: "100%", maxWidth: "448px" }}
        />
        <Box sx={{ width: "192px" }}>
          <Box
            component="label"
            htmlFor="filter-form"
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
            Form
          </Box>
          <Select id="filter-form" value={form} onChange={(e) => setForm(e.target.value, { offset: null })}>
            <option value="">All forms</option>
            {medicineForms.map((f) => (
              <option key={f} value={f}>
                {medicineFormLabel(f)}
              </option>
            ))}
          </Select>
        </Box>
        <Checkbox
          label="Include inactive"
          checked={includeInactive}
          onChange={(e) => setInactive(e.target.checked ? "1" : null, { offset: null })}
          sx={{ pb: 1.25 }}
        />
      </Toolbar>

      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Loading the catalogue" />
      ) : data.items.length === 0 ? (
        <EmptyState
          title={filtered ? "No medicine matches these filters" : "The catalogue is empty"}
          action={
            !filtered &&
            can("medicines:manage") && (
              <Button variant="primary" onClick={() => setAdding(true)}>
                Add the first medicine
              </Button>
            )
          }
        >
          {filtered ? "Check the spelling or clear the form filter." : "Medicines you add appear here."}
        </EmptyState>
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          <Table>
            <THead>
              <tr>
                <TH>Medicine</TH>
                <TH>Generic name</TH>
                <TH>Form</TH>
                <TH align="right">Selling price</TH>
                <TH align="right">Reorder level</TH>
                <TH>Status</TH>
              </tr>
            </THead>
            <TBody>
              {data.items.map((m) => (
                <TR key={m.id} muted={!m.is_active} onClick={() => router.push(`/pharmacy/medicines/${m.id}`)}>
                  <TD>
                    <Box
                      component={Link}
                      href={`/pharmacy/medicines/${m.id}`}
                      sx={{ "&:hover": { textDecoration: "underline" } }}
                    >
                      <MedicineName medicine={{ ...m, form: undefined, generic_name: null }} />
                    </Box>
                  </TD>
                  <TD sx={{ color: "text.secondary" }}>
                    {m.generic_name ?? (
                      <Box component="span" sx={{ color: "text.muted" }}>
                        –
                      </Box>
                    )}
                  </TD>
                  <TD>{medicineFormLabel(m.form)}</TD>
                  <TD align="right">
                    {m.unit_price === null ? (
                      <Box component="span" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "warning.main" }}>
                        No price yet
                      </Box>
                    ) : (
                      <MoneyText amount={m.unit_price} />
                    )}
                  </TD>
                  <TD align="right">{qty(m.reorder_level)}</TD>
                  <TD>
                    <ActiveStatusMark active={m.is_active} />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="medicines" />
        </Box>
      )}

      {can("medicines:manage") && (
        <AddMedicineDialog
          open={adding}
          onOpenChange={setAdding}
          onAdded={(m) => router.push(`/pharmacy/medicines/${m.id}`)}
        />
      )}
    </>
  );
}

const EMPTY: MedicineFormInput = {
  name: "",
  generic_name: "",
  form: "" as MedicineForm,
  strength: "",
  reorder_level: "0",
  drug_class: "",
  unit_price: "",
  otc: false,
  is_active: true,
};

function AddMedicineDialog({
  open,
  onOpenChange,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onAdded: (m: Medicine) => void;
}) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const canPrice = can("medicines:price");
  const canOtc = can("pharmacy:manage");
  const [schema] = useState(() => makeMedicineSchema());
  const [topError, setTopError] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);

  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<MedicineFormInput, unknown, MedicineFormOutput>({
    resolver: zodResolver(schema),
    defaultValues: EMPTY,
  });

  const close = (o: boolean) => {
    if (!o) {
      reset(EMPTY);
      setTopError(null);
      setUnconfirmed(false);
    }
    onOpenChange(o);
  };

  const onSubmit = async (v: MedicineFormOutput) => {
    setTopError(null);
    setUnconfirmed(false);
    const body: Record<string, unknown> = {
      name: v.name,
      form: v.form,
      strength: v.strength,
      reorder_level: v.reorder_level,
    };
    if (v.generic_name) body.generic_name = v.generic_name;
    if (v.drug_class) body.drug_class = v.drug_class;
    if (canPrice && v.unit_price) body.unit_price = v.unit_price;
    if (canOtc && v.otc) body.otc = true;
    try {
      const created = await api.post<Medicine>("/medicines", body);
      void qc.invalidateQueries({ queryKey: medicineKeys.all });
      void qc.invalidateQueries({ queryKey: ["pharmacy"] });
      toast.success(`Added ${created.name}${created.strength ? ` ${created.strength}` : ""}`);
      close(false);
      onAdded(created);
    } catch (err) {
      void qc.invalidateQueries({ queryKey: medicineKeys.all });
      if (isApiError(err) && err.networkError) {
        // A repeat would usually be refused as a duplicate; check the list first (guide 9.3).
        setUnconfirmed(true);
        return;
      }
      setTopError(applyServerErrors(err, setError, MEDICINE_FIELDS));
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title="Add medicine"
      description="Name, form and strength together must be new to the catalogue."
      size="lg"
      dismissable={!isSubmitting}
      footer={
        <>
          <Button variant="ghost" onClick={() => close(false)} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form="medicine-add-form" variant="primary" loading={isSubmitting}>
            Add medicine
          </Button>
        </>
      }
    >
      <Box
        component="form"
        id="medicine-add-form"
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        sx={{ "& > :not(:last-child)": { mb: 2 } }}
      >
        <FormError message={topError} />
        {unconfirmed && (
          <Notice tone="caution" title="We couldn't confirm the medicine was added">
            Close this and search the catalogue for it before adding it again.
          </Notice>
        )}
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
          <Field
            label="Name"
            htmlFor="med-name"
            error={errors.name?.message}
            required
            hint="As it appears on the pack."
          >
            <Input
              {...fieldAria("med-name", errors.name?.message, true)}
              maxLength={150}
              autoComplete="off"
              autoFocus
              {...register("name")}
            />
          </Field>
          <Field label="Generic name" htmlFor="med-generic" error={errors.generic_name?.message} optional>
            <Input
              {...fieldAria("med-generic", errors.generic_name?.message)}
              maxLength={150}
              autoComplete="off"
              {...register("generic_name")}
            />
          </Field>
          <Field
            label="Drug class"
            htmlFor="med-class"
            error={errors.drug_class?.message}
            hint="Like Penicillins or NSAIDs. Prescribing checks it against the patient's allergies."
            optional
          >
            <Input
              {...fieldAria("med-class", errors.drug_class?.message, true)}
              maxLength={100}
              autoComplete="off"
              {...register("drug_class")}
            />
          </Field>
          <Field label="Form" htmlFor="med-form" error={errors.form?.message} required>
            <Select {...fieldAria("med-form", errors.form?.message)} {...register("form")}>
              <option value="" disabled>
                Choose
              </option>
              {medicineForms.map((f) => (
                <option key={f} value={f}>
                  {medicineFormLabel(f)}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Strength"
            htmlFor="med-strength"
            error={errors.strength?.message}
            hint="For example 500 mg or 5 mg/ml."
            required
          >
            <Input
              {...fieldAria("med-strength", errors.strength?.message, true)}
              maxLength={50}
              autoComplete="off"
              {...register("strength")}
            />
          </Field>
          <Field
            label="Reorder level"
            htmlFor="med-reorder"
            error={errors.reorder_level?.message}
            hint="Usable units at or below this count as low stock."
            required
          >
            <Input
              {...fieldAria("med-reorder", errors.reorder_level?.message, true)}
              inputMode="numeric"
              {...register("reorder_level")}
            />
          </Field>
          {canPrice ? (
            <Field
              label="Selling price per unit"
              htmlFor="med-price"
              error={errors.unit_price?.message}
              hint="Needed before it can be dispensed. Up to two decimals."
              optional
            >
              <Input
                {...fieldAria("med-price", errors.unit_price?.message, true)}
                inputMode="decimal"
                sx={{ fontVariantNumeric: "tabular-nums" }}
                {...register("unit_price")}
              />
            </Field>
          ) : (
            <Box
              component="p"
              sx={{ alignSelf: "flex-end", pb: 1, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}
            >
              Someone with pricing permission sets the selling price. Until then it can&apos;t be dispensed.
            </Box>
          )}
          {canOtc && (
            <Box sx={{ gridColumn: { sm: "span 2 / span 2" } }}>
              <Checkbox label="Sold over the counter" hint="The pharmacy counter may sell it without a prescription." {...register("otc")} />
            </Box>
          )}
        </Box>
      </Box>
    </Dialog>
  );
}
