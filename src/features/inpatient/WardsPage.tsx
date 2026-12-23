"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { invalidateWards, useWards } from "@/api/admissions";
import { api, isApiError, type ApiError } from "@/api/client";
import { fetchAllPages } from "@/api/paging";
import type { Bed, Service, Ward } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  ActiveStatusMark,
  Button,
  ButtonLink,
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
  Section,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  fieldAria,
} from "@/components/ui";
import { visuallyHidden } from "@/theme/visuallyHidden";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";

/** Wards and their beds (guide 3.15, `wards:manage`; reading them needs `admissions:read`). */
export function WardsPage() {
  return (
    <Guard all={["wards:manage", "admissions:read"]}>
      <Wards />
    </Guard>
  );
}

/** Active `bed` services: what a bed can cost per day (`services:read`). */
function useBedServices(enabled: boolean) {
  return useQuery({
    queryKey: ["services", "beds"],
    queryFn: ({ signal }) => fetchAllPages<Service>("/services", { category: "bed" }, signal),
    enabled,
    staleTime: 5 * 60_000,
  });
}

function Wards() {
  const [inactive, setInactive] = useState(false);
  const wards = useWards(inactive);
  const [editingWard, setEditingWard] = useState<Ward | "new" | null>(null);
  const [editingBed, setEditingBed] = useState<{ ward: Ward; bed: Bed | null } | null>(null);

  return (
    <>
      <PageHeader
        title="Wards and beds"
        description="Where patients are admitted, and what each bed costs per day. Take a ward or bed out of use rather than delete it; it must be empty first."
        actions={
          <>
            <ButtonLink href="/wards">Bed board</ButtonLink>
            <Button variant="primary" icon={<AddRounded sx={{ fontSize: 18 }} />} onClick={() => setEditingWard("new")}>
              Add ward
            </Button>
          </>
        }
      />
      <Box sx={{ mb: 2 }}>
        <Checkbox checked={inactive} onChange={(e) => setInactive(e.target.checked)} label="Show inactive wards and beds" />
      </Box>
      {wards.error && !wards.data ? (
        <ErrorNotice error={wards.error} onRetry={() => wards.refetch()} />
      ) : !wards.data ? (
        <LoadingBlock label="Loading wards" />
      ) : wards.data.length === 0 ? (
        <EmptyState title="No wards yet">Add a ward (or a block of cabins), then its beds.</EmptyState>
      ) : (
        <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
          {wards.data.map((w) => (
            <WardSection
              key={w.id}
              ward={w}
              showInactive={inactive}
              onEditWard={() => setEditingWard(w)}
              onAddBed={() => setEditingBed({ ward: w, bed: null })}
              onEditBed={(bed) => setEditingBed({ ward: w, bed })}
            />
          ))}
        </Box>
      )}
      {editingWard && <WardDialog ward={editingWard === "new" ? null : editingWard} onClose={() => setEditingWard(null)} />}
      {editingBed && <BedDialog ward={editingBed.ward} bed={editingBed.bed} onClose={() => setEditingBed(null)} />}
    </>
  );
}

function WardSection({
  ward,
  showInactive,
  onEditWard,
  onAddBed,
  onEditBed,
}: {
  ward: Ward;
  showInactive: boolean;
  onEditWard: () => void;
  onAddBed: () => void;
  onEditBed: (bed: Bed) => void;
}) {
  const beds = ward.beds.filter((b) => showInactive || b.is_active);
  return (
    <Section
      title={
        <Box component="span" sx={{ display: "inline-flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
          {ward.name}
          {!ward.is_active && <ActiveStatusMark active={false} />}
        </Box>
      }
      actions={
        <>
          <Button size="sm" variant="ghost" onClick={onEditWard} aria-label={`Change ${ward.name}`}>
            Change ward
          </Button>
          {ward.is_active && (
            <Button size="sm" icon={<AddRounded sx={{ fontSize: 16 }} />} onClick={onAddBed} aria-label={`Add a bed to ${ward.name}`}>
              Add bed
            </Button>
          )}
        </>
      }
    >
      {beds.length === 0 ? (
        <Box sx={{ typography: "body2", color: "text.secondary" }}>No beds yet.</Box>
      ) : (
        <Table label={`Beds in ${ward.name}`}>
          <THead>
            <tr>
              <TH>Bed</TH>
              <TH>Charged as</TH>
              <TH align="right">Per day</TH>
              <TH>Status</TH>
              <TH>
                <Box component="span" sx={visuallyHidden}>
                  Actions
                </Box>
              </TH>
            </tr>
          </THead>
          <TBody>
            {beds.map((b) => (
              <TR key={b.id} muted={!b.is_active}>
                <TD sx={{ fontWeight: 500 }}>{b.label}</TD>
                <TD>
                  {b.daily_charge.name}
                  <Box sx={{ typography: "caption", color: "text.secondary", fontFamily: "monospace" }}>{b.daily_charge.code}</Box>
                </TD>
                <TD align="right">
                  <MoneyText amount={b.daily_charge.price} />
                </TD>
                <TD>
                  <ActiveStatusMark active={b.is_active} />
                </TD>
                <TD align="right">
                  <Button size="sm" variant="ghost" onClick={() => onEditBed(b)} aria-label={`Change bed ${b.label} in ${ward.name}`}>
                    Change
                  </Button>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Section>
  );
}

const fieldErrors = (error: unknown): Record<string, string> =>
  isApiError(error)
    ? Object.fromEntries((error as ApiError).fields.filter((f) => f.loc.length === 2).map((f) => [String(f.loc[1]), f.msg]))
    : {};

/** A second try after a lost connection would say the name is taken if the first got through. */
const LOST = "The connection dropped. The list has been reloaded: check it before trying again.";

function WardDialog({ ward, onClose }: { ward: Ward | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(ward?.name ?? "");
  const [active, setActive] = useState(ward?.is_active ?? true);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const n = name.trim();
  const problem = n.length < 2 ? "At least 2 characters." : n.length > 100 ? "At most 100 characters." : undefined;
  const shown = (touched ? problem : undefined) ?? fieldErrors(error).name;

  const save = async () => {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    setError(null);
    try {
      if (ward) {
        const body: Record<string, unknown> = {};
        if (n !== ward.name) body.name = n;
        if (active !== ward.is_active) body.is_active = active;
        if (Object.keys(body).length) await api.patch(`/wards/${ward.id}`, body);
      } else await api.post("/wards", { name: n });
      void invalidateWards(qc);
      toast.success(ward ? `${n} saved` : `${n} added`, { description: ward ? undefined : "Add its beds next." });
      onClose();
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        void invalidateWards(qc);
        setError(new Error(LOST));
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
      confirmDiscard={n !== (ward?.name ?? "")}
      size="sm"
      title={ward ? `Change ${ward.name}` : "Add a ward"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={busy}>
            {ward ? "Save ward" : "Add ward"}
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} />
        <Field label="Name" htmlFor="ward-name" required error={shown} hint="A ward or a block of cabins, e.g. “Female ward”.">
          <Input {...fieldAria("ward-name", shown, true)} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" autoFocus />
        </Field>
        {ward && (
          <Checkbox
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
            label="Active"
            hint="Untick to close the ward. Move or discharge its patients first."
          />
        )}
      </Box>
    </Dialog>
  );
}

function BedDialog({ ward, bed, onClose }: { ward: Ward; bed: Bed | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const readsServices = can("services:read");
  const services = useBedServices(readsServices);
  const [label, setLabel] = useState(bed?.label ?? "");
  const [serviceId, setServiceId] = useState(bed?.daily_charge.id ?? "");
  const [active, setActive] = useState(bed?.is_active ?? true);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const l = label.trim();
  const problems = {
    label: !l ? "Enter the bed's number or name." : l.length > 50 ? "At most 50 characters." : undefined,
    service_id: !serviceId ? "Choose what a day in it costs." : undefined,
  };
  const server = fieldErrors(error);
  const shown = (k: "label" | "service_id") => (touched ? problems[k] : undefined) ?? server[k];

  const save = async () => {
    setTouched(true);
    if (problems.label || problems.service_id) return;
    setBusy(true);
    setError(null);
    try {
      if (bed) {
        const body: Record<string, unknown> = {};
        if (l !== bed.label) body.label = l;
        if (serviceId !== bed.daily_charge.id) body.service_id = serviceId;
        if (active !== bed.is_active) body.is_active = active;
        if (Object.keys(body).length) await api.patch(`/beds/${bed.id}`, body);
      } else await api.post(`/wards/${ward.id}/beds`, { label: l, service_id: serviceId });
      void invalidateWards(qc);
      toast.success(bed ? `Bed ${l} saved` : `Bed ${l} added to ${ward.name}`);
      onClose();
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        void invalidateWards(qc);
        setError(new Error(LOST));
      } else setError(err);
    } finally {
      setBusy(false);
    }
  };

  const options = services.data ?? [];
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      dismissable={!busy}
      confirmDiscard={l !== (bed?.label ?? "") || serviceId !== (bed?.daily_charge.id ?? "")}
      title={bed ? `Change bed ${bed.label}` : `Add a bed to ${ward.name}`}
      description={bed ? ward.name : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={busy} disabled={!bed && !readsServices}>
            {bed ? "Save bed" : "Add bed"}
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} />
        <Field label="Bed" htmlFor="bed-label" required error={shown("label")} hint="Its number or name in the ward, e.g. “M-04”.">
          <Input {...fieldAria("bed-label", shown("label"), true)} value={label} onChange={(e) => setLabel(e.target.value)} autoComplete="off" autoFocus />
        </Field>
        {readsServices ? (
          <Field
            label="Charged per day as"
            htmlFor="bed-service"
            required
            error={shown("service_id")}
            hint={
              bed
                ? "Patients in the bed now are billed at the charge it has when they leave."
                : "An active Bed entry on the price list. Add it there first if it's missing."
            }
          >
            <Select {...fieldAria("bed-service", shown("service_id"), true)} value={serviceId} onChange={(e) => setServiceId(e.target.value)} disabled={services.isPending}>
              <option value="">{services.isPending ? "Loading the price list…" : "Choose…"}</option>
              {options.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.price})
                </option>
              ))}
              {bed && !options.some((s) => s.id === bed.daily_charge.id) && (
                <option value={bed.daily_charge.id}>{bed.daily_charge.name} (inactive)</option>
              )}
            </Select>
          </Field>
        ) : (
          <Notice tone="caution" title={bed ? "The daily charge can't be changed from this account" : "You can't add a bed from this account"}>
            It is chosen from the price list, which needs the permission services:read. Ask an administrator.
          </Notice>
        )}
        {services.error && !services.data && <ErrorNotice compact error={services.error} onRetry={() => services.refetch()} />}
        {bed && (
          <Checkbox
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
            label="Active"
            hint="Untick to take the bed out of use. It must be empty."
          />
        )}
      </Box>
    </Dialog>
  );
}
