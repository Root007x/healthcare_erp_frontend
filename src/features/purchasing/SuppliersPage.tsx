"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/api/client";
import type { Supplier } from "@/api/types";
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
  PageHeader,
  Pagination,
  SearchInput,
  StatusMark,
  Table,
  TBody,
  TD,
  Textarea,
  TH,
  THead,
  Toolbar,
  TR,
  fieldAria,
} from "@/components/ui";
import { changedFields, serverFormError } from "@/lib/forms";
import { useDebounced, useOffset, useSearchParamState } from "@/lib/hooks";
import { PURCHASING_READERS, invalidatePurchasing, useSuppliers } from "./api";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";

const LIMIT = 50;

/** The supplier register (guide 3.10): read by purchasing and the pharmacy, changed by `purchasing:order`. */
export function SuppliersPage() {
  return (
    <Guard any={PURCHASING_READERS}>
      <Suppliers />
    </Guard>
  );
}

function Suppliers() {
  const { can } = useAuth();
  const [searchParam, setSearch] = useSearchParamState("q");
  const [inactiveParam, setInactive] = useSearchParamState("inactive");
  const [offset, setOffset] = useOffset();
  const [text, setText] = useState(searchParam);
  const search = useDebounced(text.trim(), 300);
  const includeInactive = inactiveParam === "1";
  const { data, error, isPending, isFetching, refetch } = useSuppliers({ search, includeInactive, offset, limit: LIMIT });
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const canEdit = can("purchasing:order");

  return (
    <>
      <PageHeader
        title="Suppliers"
        description="Who the pharmacy buys medicines from. Suppliers are deactivated, never deleted."
        actions={
          canEdit && (
            <Button variant="primary" icon={<AddRounded sx={{ fontSize: 16 }} />} onClick={() => setAdding(true)}>
              Add supplier
            </Button>
          )
        }
      />
      <Toolbar>
        <SearchInput
          label="Search by name"
          value={text}
          onChange={(v) => {
            setText(v);
            setSearch(v.trim() || null, { offset: null });
          }}
          sx={{ width: "280px" }}
        />
        <Box sx={{ pb: 1 }}>
          <Checkbox
            label="Include inactive ones"
            checked={includeInactive}
            onChange={(e) => setInactive(e.target.checked ? "1" : null, { offset: null })}
          />
        </Box>
      </Toolbar>

      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Loading suppliers" />
      ) : data.items.length === 0 ? (
        <EmptyState title={search ? "No supplier matches" : "No suppliers yet"}>
          {canEdit && !search ? "Add the companies the pharmacy orders from." : null}
        </EmptyState>
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          <Table label="Suppliers">
            <THead>
              <tr>
                <TH>Name</TH>
                <TH>Contact</TH>
                <TH>Phone</TH>
                <TH>Email</TH>
              </tr>
            </THead>
            <TBody>
              {data.items.map((s) => (
                <TR key={s.id} muted={!s.is_active} onClick={() => router.push(`/pharmacy/suppliers/${s.id}`)}>
                  <TD>
                    <Box component="span" sx={{ fontWeight: 500 }}>
                      {s.name}
                    </Box>
                    {!s.is_active && (
                      <Box component="span" sx={{ ml: 1 }}>
                        <StatusMark tone="muted">Inactive</StatusMark>
                      </Box>
                    )}
                  </TD>
                  <TD>{s.contact_person ?? "–"}</TD>
                  <TD>{s.phone ?? "–"}</TD>
                  <TD>{s.email ?? "–"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="suppliers" />
        </Box>
      )}

      {adding && <SupplierDialog onClose={() => setAdding(false)} />}
    </>
  );
}

const optional = (max: number, min = 0) =>
  z
    .string()
    .trim()
    .refine((v) => v === "" || v.length >= min, `At least ${min} characters, or leave it empty.`)
    .refine((v) => v.length <= max, `At most ${max} characters.`)
    .transform((v) => (v === "" ? null : v));

const schema = z.object({
  name: z.string().trim().min(2, "At least 2 characters.").max(100, "At most 100 characters."),
  contact_person: optional(200, 2),
  phone: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\+?[0-9 ()-]{3,30}$/.test(v), "Digits, spaces, brackets and dashes, with an optional +.")
    .transform((v) => (v === "" ? null : v)),
  email: z
    .string()
    .trim()
    .refine((v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Enter an email address like orders@example.com.")
    .transform((v) => (v === "" ? null : v)),
  address: optional(500),
});
type In = z.input<typeof schema>;
type Out = z.output<typeof schema>;
const FIELDS = ["name", "contact_person", "phone", "email", "address"] as const;

export function SupplierDialog({ supplier, onClose }: { supplier?: Supplier; onClose: () => void }) {
  const qc = useQueryClient();
  const [top, setTop] = useState<unknown>(null);
  const [toggling, setToggling] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<In, unknown, Out>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: supplier?.name ?? "",
      contact_person: supplier?.contact_person ?? "",
      phone: supplier?.phone ?? "",
      email: supplier?.email ?? "",
      address: supplier?.address ?? "",
    },
  });

  const onSubmit = async (v: Out) => {
    setTop(null);
    try {
      if (!supplier) {
        const body = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null));
        const made = await api.post<Supplier>("/suppliers", body);
        toast.success(`${made.name} added`);
      } else {
        const diff = changedFields<Out>(supplier, v);
        if (Object.keys(diff).length) await api.patch<Supplier>(`/suppliers/${supplier.id}`, diff);
        toast.success("Supplier saved");
      }
      invalidatePurchasing(qc);
      onClose();
    } catch (err) {
      setTop(serverFormError(err, setError, FIELDS));
    }
  };

  const toggle = async () => {
    if (!supplier) return;
    setToggling(true);
    setTop(null);
    try {
      await api.patch<Supplier>(`/suppliers/${supplier.id}`, { is_active: !supplier.is_active });
      toast.success(supplier.is_active ? `${supplier.name} deactivated` : `${supplier.name} is active again`);
      invalidatePurchasing(qc);
      onClose();
    } catch (err) {
      setTop(err);
    } finally {
      setToggling(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={supplier ? `Edit ${supplier.name}` : "Add a supplier"}
      size="md"
      dismissable={!isSubmitting && !toggling}
      confirmDiscard={isDirty}
      footer={
        <>
          {supplier && (
            <Button
              variant={supplier.is_active ? "quiet-danger" : "secondary"}
              onClick={toggle}
              loading={toggling}
              disabled={isSubmitting}
              sx={{ mr: "auto" }}
            >
              {supplier.is_active ? "Deactivate" : "Make active again"}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting || toggling}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="supplier-form"
            variant="primary"
            loading={isSubmitting}
            disabled={(!!supplier && !isDirty) || toggling}
          >
            {supplier ? "Save supplier" : "Add supplier"}
          </Button>
        </>
      }
    >
      <Box component="form" id="supplier-form" onSubmit={handleSubmit(onSubmit)} noValidate sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={top} />
        {supplier && !supplier.is_active && (
          <Box component="p" sx={{ m: 0, typography: "body2", color: "text.secondary" }}>
            Inactive: new orders can&apos;t be written to this supplier.
          </Box>
        )}
        <Field label="Name" htmlFor="sup-name" error={errors.name?.message} hint="Unique, whatever the capitals." required>
          <Input {...fieldAria("sup-name", errors.name?.message, true)} maxLength={100} autoFocus {...register("name")} />
        </Field>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
          <Field label="Contact person" htmlFor="sup-contact" error={errors.contact_person?.message} optional>
            <Input {...fieldAria("sup-contact", errors.contact_person?.message)} maxLength={200} {...register("contact_person")} />
          </Field>
          <Field label="Phone" htmlFor="sup-phone" error={errors.phone?.message} optional>
            <Input {...fieldAria("sup-phone", errors.phone?.message)} type="tel" maxLength={30} {...register("phone")} />
          </Field>
        </Box>
        <Field label="Email" htmlFor="sup-email" error={errors.email?.message} optional>
          <Input {...fieldAria("sup-email", errors.email?.message)} type="email" maxLength={254} {...register("email")} />
        </Field>
        <Field label="Address" htmlFor="sup-address" error={errors.address?.message} optional>
          <Textarea {...fieldAria("sup-address", errors.address?.message)} rows={2} maxLength={500} {...register("address")} />
        </Field>
      </Box>
    </Dialog>
  );
}
