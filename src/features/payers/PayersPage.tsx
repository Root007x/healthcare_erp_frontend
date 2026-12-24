"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/api/client";
import { payerKeys, usePayers } from "@/api/payers";
import type { Payer } from "@/api/types";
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
  Select,
  StatusMark,
  Table,
  TBody,
  TD,
  Textarea,
  TextLink,
  TH,
  THead,
  Toolbar,
  TR,
  fieldAria,
} from "@/components/ui";
import { changedFields, serverFormError } from "@/lib/forms";
import { options, payerKindLabel } from "@/lib/labels";
import { useDebounced, useOffset, useSearchParamState } from "@/lib/hooks";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";

const LIMIT = 50;

/** The insurers and companies that pay patients' bills (guide 3.9), changed by `payers:manage`. */
export function PayersPage() {
  return (
    <Guard all={["payers:read"]}>
      <Payers />
    </Guard>
  );
}

function Payers() {
  const { can } = useAuth();
  const [searchParam, setSearch] = useSearchParamState("q");
  const [inactiveParam, setInactive] = useSearchParamState("inactive");
  const [offset, setOffset] = useOffset();
  const [text, setText] = useState(searchParam);
  const search = useDebounced(text.trim(), 300);
  const includeInactive = inactiveParam === "1";
  const { data, error, isPending, isFetching, refetch } = usePayers({ search, includeInactive, offset, limit: LIMIT });
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const canEdit = can("payers:manage");

  return (
    <>
      <PageHeader
        title="Insurers and companies"
        description="Who pays part or all of some patients' bills. They are deactivated, never deleted."
        actions={
          canEdit && (
            <Button variant="primary" icon={<AddRounded sx={{ fontSize: 16 }} />} onClick={() => setAdding(true)}>
              Add payer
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
        <LoadingBlock label="Loading insurers and companies" />
      ) : data.items.length === 0 ? (
        <EmptyState title={search ? "No insurer or company matches" : "No insurers or companies yet"}>
          {canEdit && !search ? "Add an insurer, or a company that pays its people's bills." : null}
        </EmptyState>
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          <Table label="Insurers and companies">
            <THead>
              <tr>
                <TH>Name</TH>
                <TH>Kind</TH>
                <TH>Contact</TH>
                <TH>Phone</TH>
                <TH>Email</TH>
              </tr>
            </THead>
            <TBody>
              {data.items.map((s) => (
                <TR key={s.id} muted={!s.is_active} onClick={() => router.push(`/billing/payers/${s.id}`)}>
                  <TD>
                    <TextLink href={`/billing/payers/${s.id}`} sx={{ fontWeight: 500 }}>
                      {s.name}
                    </TextLink>
                    {!s.is_active && (
                      <Box component="span" sx={{ ml: 1 }}>
                        <StatusMark tone="muted">Inactive</StatusMark>
                      </Box>
                    )}
                  </TD>
                  <TD>{payerKindLabel[s.kind]}</TD>
                  <TD>{s.contact_person ?? "–"}</TD>
                  <TD>{s.phone ?? "–"}</TD>
                  <TD>{s.email ?? "–"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="payers" />
        </Box>
      )}

      {adding && <PayerDialog onClose={() => setAdding(false)} />}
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
  kind: z.enum(["insurance", "corporate"]),
  contact_person: optional(200, 2),
  phone: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\+?[0-9 ()-]{3,30}$/.test(v), "Digits, spaces, brackets and dashes, with an optional +.")
    .transform((v) => (v === "" ? null : v)),
  email: z
    .string()
    .trim()
    .refine((v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Enter an email address like claims@example.com.")
    .transform((v) => (v === "" ? null : v)),
  address: optional(500),
});
type In = z.input<typeof schema>;
type Out = z.output<typeof schema>;
const FIELDS = ["name", "kind", "contact_person", "phone", "email", "address"] as const;

export function PayerDialog({ payer, onClose }: { payer?: Payer; onClose: () => void }) {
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
      name: payer?.name ?? "",
      kind: payer?.kind ?? "insurance",
      contact_person: payer?.contact_person ?? "",
      phone: payer?.phone ?? "",
      email: payer?.email ?? "",
      address: payer?.address ?? "",
    },
  });

  const onSubmit = async (v: Out) => {
    setTop(null);
    try {
      if (!payer) {
        const body = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null));
        const made = await api.post<Payer>("/payers", body);
        toast.success(`${made.name} added`);
      } else {
        const diff = changedFields<Out>(payer, v);
        if (Object.keys(diff).length) await api.patch<Payer>(`/payers/${payer.id}`, diff);
        toast.success("Changes saved");
      }
      void qc.invalidateQueries({ queryKey: payerKeys.all });
      onClose();
    } catch (err) {
      setTop(serverFormError(err, setError, FIELDS));
    }
  };

  const toggle = async () => {
    if (!payer) return;
    setToggling(true);
    setTop(null);
    try {
      await api.patch<Payer>(`/payers/${payer.id}`, { is_active: !payer.is_active });
      toast.success(payer.is_active ? `${payer.name} deactivated` : `${payer.name} is active again`);
      void qc.invalidateQueries({ queryKey: payerKeys.all });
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
      title={payer ? `Edit ${payer.name}` : "Add an insurer or company"}
      size="md"
      dismissable={!isSubmitting && !toggling}
      confirmDiscard={isDirty}
      footer={
        <>
          {payer && (
            <Button
              variant={payer.is_active ? "quiet-danger" : "secondary"}
              onClick={toggle}
              loading={toggling}
              disabled={isSubmitting}
              sx={{ mr: "auto" }}
            >
              {payer.is_active ? "Deactivate" : "Make active again"}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting || toggling}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="payer-form"
            variant="primary"
            loading={isSubmitting}
            disabled={(!!payer && !isDirty) || toggling}
          >
            {payer ? "Save changes" : "Add payer"}
          </Button>
        </>
      }
    >
      <Box component="form" id="payer-form" onSubmit={handleSubmit(onSubmit)} noValidate sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={top} />
        {payer && !payer.is_active && (
          <Box component="p" sx={{ m: 0, typography: "body2", color: "text.secondary" }}>
            Inactive: no new policies or claims. What it owes can still be settled.
          </Box>
        )}
        <Field label="Name" htmlFor="payer-name" error={errors.name?.message} hint="Unique, whatever the capitals." required>
          <Input {...fieldAria("payer-name", errors.name?.message, true)} maxLength={100} autoFocus {...register("name")} />
        </Field>
        <Field label="Kind" htmlFor="payer-kind" error={errors.kind?.message} required>
          <Select {...fieldAria("payer-kind", errors.kind?.message)} {...register("kind")}>
            {options(payerKindLabel).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" } }}>
          <Field label="Contact person" htmlFor="payer-contact" error={errors.contact_person?.message} optional>
            <Input {...fieldAria("payer-contact", errors.contact_person?.message)} maxLength={200} {...register("contact_person")} />
          </Field>
          <Field label="Phone" htmlFor="payer-phone" error={errors.phone?.message} optional>
            <Input {...fieldAria("payer-phone", errors.phone?.message)} type="tel" maxLength={30} {...register("phone")} />
          </Field>
        </Box>
        <Field label="Email" htmlFor="payer-email" error={errors.email?.message} optional>
          <Input {...fieldAria("payer-email", errors.email?.message)} type="email" maxLength={254} {...register("email")} />
        </Field>
        <Field label="Address" htmlFor="payer-address" error={errors.address?.message} optional>
          <Textarea {...fieldAria("payer-address", errors.address?.message)} rows={2} maxLength={500} {...register("address")} />
        </Field>
      </Box>
    </Dialog>
  );
}
