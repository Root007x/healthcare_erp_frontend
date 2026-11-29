"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { MoreHorizontal, Plus } from "lucide-react";
import { api, isApiError } from "@/api/client";
import type { Service, ServiceCategory } from "@/api/types";
import { useDepartments, useDoctors } from "@/api/lookups";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorNotice,
  Field,
  FormError,
  IconButton,
  Ident,
  Input,
  LoadingBlock,
  Menu,
  MenuItem,
  MoneyText,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  StatusMark,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Textarea,
  Toolbar,
  fieldAria,
} from "@/components/ui";
import { applyServerErrors, changedFields, SERVICE_CODE } from "@/lib/forms";
import { useDebounced, useOffset, useSearchParamState } from "@/lib/hooks";
import { options, serviceCategoryLabel } from "@/lib/labels";
import { normaliseAmount } from "@/lib/money";
import { billingKeys, useServices } from "./api";
import { moneyField } from "./moneyFields";

const LIMIT = 50;
const CATEGORIES = options(serviceCategoryLabel);
const CATEGORY_VALUES = Object.keys(serviceCategoryLabel) as [ServiceCategory, ...ServiceCategory[]];

export function ServicesPage() {
  return (
    <Guard all={["services:read"]}>
      <PriceList />
    </Guard>
  );
}

function PriceList() {
  const { can } = useAuth();
  const manage = can("services:manage");
  const [q, setQ] = useSearchParamState("q");
  const [categoryParam, setCategory] = useSearchParamState("category");
  const [inactiveParam, setInactive] = useSearchParamState("inactive");
  const [offset, setOffset] = useOffset();
  const [draft, setDraft] = useState(q);
  const search = useDebounced(draft.trim(), 300);
  const [editing, setEditing] = useState<Service | "new" | null>(null);
  const [toggling, setToggling] = useState<Service | null>(null);
  const qc = useQueryClient();

  useEffect(() => {
    if (search !== q) setQ(search, { offset: null });
  }, [search, q, setQ]);

  const category = (CATEGORY_VALUES as string[]).includes(categoryParam) ? (categoryParam as ServiceCategory) : "";
  const includeInactive = manage && inactiveParam === "1";

  const { data, error, isPending, isFetching, refetch } = useServices({
    search: q,
    category,
    include_inactive: includeInactive,
    offset,
    limit: LIMIT,
  });

  const setActive = async (s: Service, active: boolean) => {
    // PATCH ends in the same state when repeated, so a lost response is safe to retry (guide 9.3).
    await api.patch<Service>(`/services/${s.id}`, { is_active: active });
    void qc.invalidateQueries({ queryKey: billingKeys.servicesAll });
    toast.success(active ? "Service reactivated" : "Service deactivated");
  };

  return (
    <>
      <PageHeader
        title="Price list"
        description="Services and their current prices. Invoices take the price at the moment they're issued, so changing a price doesn't touch earlier invoices."
        actions={
          manage && (
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>
              Add service
            </Button>
          )
        }
      />

      <Toolbar>
        <SearchInput label="Search services" value={draft} onChange={setDraft} placeholder="Name or code" className="w-full max-w-sm" />
        <div>
          <label htmlFor="category-filter" className="sr-only">
            Category
          </label>
          <Select
            id="category-filter"
            value={category}
            onChange={(e) => setCategory(e.target.value || null, { offset: null })}
            className="w-48"
          >
            <option value="">Every category</option>
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
        </div>
        {manage && (
          <div className="pb-2.5">
            <Checkbox
              label="Show deactivated services"
              checked={includeInactive}
              onChange={(e) => setInactive(e.target.checked ? "1" : null, { offset: null })}
            />
          </div>
        )}
      </Toolbar>

      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Loading the price list" />
      ) : data.items.length === 0 ? (
        <EmptyState
          title={q || category ? "No service matches" : "The price list is empty"}
          action={
            manage && !q && !category ? (
              <Button variant="primary" onClick={() => setEditing("new")}>
                Add the first service
              </Button>
            ) : undefined
          }
        >
          {q || category ? "Try another name or code, or another category." : undefined}
        </EmptyState>
      ) : (
        <div className={isFetching ? "opacity-70 transition-opacity" : undefined}>
          <Table>
            <THead>
              <tr>
                <TH>Code</TH>
                <TH>Name</TH>
                <TH>Category</TH>
                <TH>Doctor or department</TH>
                <TH align="right">Price</TH>
                {includeInactive && <TH>Status</TH>}
                {manage && (
                  <TH>
                    <span className="sr-only">Actions</span>
                  </TH>
                )}
              </tr>
            </THead>
            <TBody>
              {data.items.map((s) => (
                <TR key={s.id} muted={!s.is_active}>
                  <TD>
                    <Ident>{s.code}</Ident>
                  </TD>
                  <TD>
                    <span className={s.is_active ? "font-semibold" : undefined}>{s.name}</span>
                    {s.description && <p className="mt-0.5 max-w-[50ch] text-xs text-ink-3">{s.description}</p>}
                  </TD>
                  <TD>{serviceCategoryLabel[s.category]}</TD>
                  <TD>
                    {[s.doctor?.full_name, s.department?.name].filter(Boolean).join(" · ") || <span className="text-ink-3">–</span>}
                  </TD>
                  <TD align="right">
                    <MoneyText amount={s.price} />
                  </TD>
                  {includeInactive && (
                    <TD>
                      {s.is_active ? <StatusMark tone="scrub">Active</StatusMark> : <StatusMark tone="muted">Deactivated</StatusMark>}
                    </TD>
                  )}
                  {manage && (
                    <TD align="right" className="py-1">
                      <Menu
                        trigger={
                          <IconButton label={`Actions for ${s.name}`}>
                            <MoreHorizontal className="size-4" />
                          </IconButton>
                        }
                      >
                        <MenuItem onSelect={() => setEditing(s)}>Edit service</MenuItem>
                        <MenuItem onSelect={() => setToggling(s)} danger={s.is_active}>
                          {s.is_active ? "Deactivate service" : "Reactivate service"}
                        </MenuItem>
                      </Menu>
                    </TD>
                  )}
                </TR>
              ))}
            </TBody>
          </Table>
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="services" />
        </div>
      )}

      {editing && <ServiceDialog service={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}

      <ConfirmDialog
        open={!!toggling}
        onOpenChange={(o) => !o && setToggling(null)}
        title={toggling?.is_active ? `Deactivate ${toggling.name}` : `Reactivate ${toggling?.name ?? ""}`}
        confirmLabel={toggling?.is_active ? "Deactivate service" : "Reactivate service"}
        tone={toggling?.is_active ? "danger" : "primary"}
        onConfirm={() => (toggling ? setActive(toggling, !toggling.is_active) : Promise.resolve())}
      >
        {toggling?.is_active
          ? "It disappears from the price list and can't be put on new invoices. Invoices already issued keep it."
          : "It comes back on the price list at its current price."}
      </ConfirmDialog>
    </>
  );
}

/* ------------------------------------------------------------ add / edit */

const serviceSchema = z.object({
  code: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => SERVICE_CODE.test(v), "2 to 30 capital letters, digits or dashes, starting with a letter or digit."),
  name: z.string().trim().min(2, "Enter a name of at least 2 characters.").max(200, "Keep it under 200 characters."),
  category: z.enum(CATEGORY_VALUES, { message: "Choose a category." }),
  price: moneyField({ required: true }).transform((v) => normaliseAmount(v) ?? v),
  description: z
    .string()
    .trim()
    .max(500, "Keep it under 500 characters.")
    .transform((v) => (v === "" ? null : v)),
  doctor_id: z.string().transform((v) => (v === "" ? null : v)),
  department_id: z.string().transform((v) => (v === "" ? null : v)),
});
type ServiceInput = z.input<typeof serviceSchema>;
type ServiceOutput = z.output<typeof serviceSchema>;
const FIELDS = ["code", "name", "category", "price", "description", "doctor_id", "department_id"] as const;

function toForm(s: Service | null): ServiceInput {
  return {
    code: s?.code ?? "",
    name: s?.name ?? "",
    category: (s?.category ?? "") as ServiceInput["category"],
    price: s?.price ?? "",
    description: s?.description ?? "",
    doctor_id: s?.doctor?.id ?? "",
    department_id: s?.department?.id ?? "",
  };
}

function original(s: Service): Partial<ServiceOutput> {
  return {
    code: s.code,
    name: s.name,
    category: s.category,
    price: normaliseAmount(s.price) ?? s.price,
    description: s.description,
    doctor_id: s.doctor?.id ?? null,
    department_id: s.department?.id ?? null,
  };
}

function ServiceDialog({ service, onClose }: { service: Service | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const doctors = useDoctors();
  const departments = useDepartments();
  const [topError, setTopError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ServiceInput, unknown, ServiceOutput>({
    resolver: zodResolver(serviceSchema),
    defaultValues: toForm(service),
  });

  const onSubmit = async (values: ServiceOutput) => {
    setTopError(null);
    try {
      if (service) {
        const diff = changedFields(original(service), values);
        if (Object.keys(diff).length === 0) {
          onClose();
          return;
        }
        await api.patch<Service>(`/services/${service.id}`, diff);
        toast.success("Service saved");
      } else {
        const body = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null));
        await api.post<Service>("/services", body);
        toast.success("Service added");
      }
      void qc.invalidateQueries({ queryKey: billingKeys.servicesAll });
      onClose();
    } catch (err) {
      if (isApiError(err) && err.networkError) void qc.invalidateQueries({ queryKey: billingKeys.servicesAll });
      if (isApiError(err) && err.status === 409) {
        setError("code", { type: "server", message: err.detail });
        return;
      }
      setTopError(applyServerErrors(err, setError, FIELDS));
    }
  };

  // Keep the current link selectable even if that doctor or department is no longer active.
  const doctorOptions = [...(doctors.data ?? [])];
  if (service?.doctor && !doctorOptions.some((d) => d.id === service.doctor!.id)) {
    doctorOptions.unshift({ id: service.doctor.id, full_name: service.doctor.full_name, designation: null, specializations: [], departments: [] });
  }
  const departmentOptions = (departments.data ?? []).filter((d) => d.is_active || d.id === service?.department?.id);
  if (service?.department && !departmentOptions.some((d) => d.id === service.department!.id)) {
    departmentOptions.unshift({
      id: service.department.id,
      name: service.department.name,
      code: service.department.code ?? "",
      description: null,
      location: null,
      phone: null,
      head_staff_id: null,
      is_active: false,
    });
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !isSubmitting && onClose()}
      title={service ? `Edit ${service.name}` : "Add service"}
      description={service ? "Only what you change is saved. A new price applies to invoices issued from now on." : undefined}
      size="lg"
      dismissable={!isSubmitting}
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <FormError message={topError} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Code" htmlFor="svc-code" error={errors.code?.message} hint="For example CONS-GEN or XRAY-CHEST." required>
            <Input
              {...fieldAria("svc-code", errors.code?.message, true)}
              className="font-mono uppercase"
              autoComplete="off"
              maxLength={30}
              autoFocus
              {...register("code")}
            />
          </Field>
          <Field label="Category" htmlFor="svc-category" error={errors.category?.message} required>
            <Select {...fieldAria("svc-category", errors.category?.message)} {...register("category")}>
              <option value="" disabled>
                Choose
              </option>
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Name" htmlFor="svc-name" error={errors.name?.message} required className="sm:col-span-2">
            <Input {...fieldAria("svc-name", errors.name?.message)} maxLength={200} {...register("name")} />
          </Field>
          <Field label="Price" htmlFor="svc-price" error={errors.price?.message} hint="0 or more, at most 2 decimals." required>
            <Input
              {...fieldAria("svc-price", errors.price?.message, true)}
              inputMode="decimal"
              autoComplete="off"
              className="tabular"
              {...register("price")}
            />
          </Field>
          <div />
          {can("staff:read") && (
            <Field
              label="Doctor"
              htmlFor="svc-doctor"
              error={errors.doctor_id?.message}
              hint="For a doctor's own consultation fee."
              optional
            >
              <Select {...fieldAria("svc-doctor", errors.doctor_id?.message, true)} {...register("doctor_id")}>
                <option value="">No doctor</option>
                {doctorOptions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.full_name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {can("departments:read") && (
            <Field label="Department" htmlFor="svc-department" error={errors.department_id?.message} optional>
              <Select {...fieldAria("svc-department", errors.department_id?.message)} {...register("department_id")}>
                <option value="">No department</option>
                {departmentOptions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Description" htmlFor="svc-description" error={errors.description?.message} optional className="sm:col-span-2">
            <Textarea
              {...fieldAria("svc-description", errors.description?.message)}
              rows={2}
              maxLength={500}
              {...register("description")}
            />
          </Field>
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-rule pt-3">
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={isSubmitting}>
            {service ? "Save changes" : "Add service"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
