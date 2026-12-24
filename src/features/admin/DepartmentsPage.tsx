"use client";

import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { Department, Specialization } from "@/api/types";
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
  PageHeader,
  SearchInput,
  Select,
  ActiveStatusMark,
  Tab,
  TabList,
  TabPanel,
  Table,
  Tabs,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Textarea,
  Toolbar,
  fieldAria,
} from "@/components/ui";
import { lostWriteError } from "@/lib/lostWrite";
import { DEPT_CODE, PHONE_STAFF, serverFormError } from "@/lib/forms";
import { useDebounced, useSearchParamState } from "@/lib/hooks";
import Box from "@mui/material/Box";
import { adminKeys, useAdminDepartments, useAdminSpecializations, useAllStaff } from "./api";
import AddRounded from "@mui/icons-material/AddRounded";
import MoreHorizRounded from "@mui/icons-material/MoreHorizRounded";

export function DepartmentsPage() {
  return (
    <Guard all={["departments:read"]}>
      <Structure />
    </Guard>
  );
}

function Structure() {
  const [tab, setTab] = useSearchParamState("tab", "departments");
  const current = tab === "specializations" ? "specializations" : "departments";
  return (
    <>
      <PageHeader
        title="Departments and specializations"
        description="Departments are where people work and where doctors see patients. Specializations describe what a doctor practises. Neither is ever deleted: deactivate what is no longer used."
      />
      <Tabs value={current} onValueChange={(v) => setTab(v)}>
        <TabList label="Structure">
          <Tab value="departments">Departments</Tab>
          <Tab value="specializations">Specializations</Tab>
        </TabList>
        <TabPanel value="departments">{current === "departments" && <DepartmentsTab />}</TabPanel>
        <TabPanel value="specializations">{current === "specializations" && <SpecializationsTab />}</TabPanel>
      </Tabs>
    </>
  );
}

/* ------------------------------------------------------------ departments */

function DepartmentsTab() {
  const qc = useQueryClient();
  const { can } = useAuth();
  const manage = can("departments:manage");
  const [draft, setDraft] = useState("");
  const search = useDebounced(draft.trim(), 300);
  const [showInactive, setShowInactive] = useState(true);
  const { data, error, refetch, isFetching } = useAdminDepartments(search, manage && showInactive);
  const [editing, setEditing] = useState<Department | "new" | null>(null);
  const [deactivating, setDeactivating] = useState<Department | null>(null);

  const reactivate = async (d: Department) => {
    try {
      await api.patch(`/departments/${d.id}`, { is_active: true });
      toast.success(`${d.name} reactivated`);
    } catch (e) {
      toast.error(isApiError(e) ? e.detail : "Couldn't reactivate the department.");
    } finally {
      void qc.invalidateQueries({ queryKey: adminKeys.departments });
    }
  };

  return (
    <>
      <Toolbar>
        <SearchInput
          label="Search departments"
          value={draft}
          onChange={setDraft}
          placeholder="Name or code"
          sx={{ width: "100%", maxWidth: "384px" }}
        />
        {manage && (
          <Checkbox
            sx={{ pb: 1.25 }}
            label="Show inactive"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
          />
        )}
        {manage && (
          <Button
            variant="primary"
            sx={{ ml: "auto" }}
            icon={<AddRounded sx={{ fontSize: 16 }} />}
            onClick={() => setEditing("new")}
          >
            New department
          </Button>
        )}
      </Toolbar>

      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : !data ? (
        <LoadingBlock label="Loading departments" />
      ) : data.length === 0 ? (
        <EmptyState title={search ? `No department matches “${search}”` : "No departments yet"} />
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          <Table>
            <THead>
              <tr>
                <TH>Code</TH>
                <TH>Name</TH>
                <TH>Location</TH>
                <TH>Phone</TH>
                <TH>Head</TH>
                <TH>Status</TH>
                {manage && (
                  <TH sx={{ width: "40px" }}>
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
                      Actions
                    </Box>
                  </TH>
                )}
              </tr>
            </THead>
            <TBody>
              {data.map((d) => (
                <TR key={d.id} muted={!d.is_active}>
                  <TD>
                    <Ident>{d.code}</Ident>
                  </TD>
                  <TD>
                    <Box component="span" sx={{ fontWeight: 500 }}>
                      {d.name}
                    </Box>
                    {d.description && (
                      <Box
                        component="span"
                        sx={{ display: "block", fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}
                      >
                        {d.description}
                      </Box>
                    )}
                  </TD>
                  <TD>
                    {d.location ?? (
                      <Box component="span" sx={{ color: "text.muted" }}>
                        –
                      </Box>
                    )}
                  </TD>
                  <TD sx={{ fontVariantNumeric: "tabular-nums" }}>
                    {d.phone ?? (
                      <Box component="span" sx={{ color: "text.muted" }}>
                        –
                      </Box>
                    )}
                  </TD>
                  <TD>
                    {d.head?.full_name ?? (
                      <Box component="span" sx={{ color: "text.muted" }}>
                        –
                      </Box>
                    )}
                  </TD>
                  <TD>
                    <ActiveStatusMark active={d.is_active} />
                  </TD>
                  {manage && (
                    <TD>
                      <Menu
                        trigger={
                          <IconButton label={`Actions for ${d.name}`}>
                            <MoreHorizRounded sx={{ fontSize: 16 }} />
                          </IconButton>
                        }
                      >
                        <MenuItem onSelect={() => setEditing(d)}>Edit details</MenuItem>
                        {d.is_active ? (
                          <MenuItem danger onSelect={() => setDeactivating(d)}>
                            Deactivate department
                          </MenuItem>
                        ) : (
                          <MenuItem onSelect={() => void reactivate(d)}>Reactivate department</MenuItem>
                        )}
                      </Menu>
                    </TD>
                  )}
                </TR>
              ))}
            </TBody>
          </Table>
        </Box>
      )}

      {manage && (
        <DepartmentDialog
          key={editing === "new" ? "new" : (editing?.id ?? "closed")}
          department={editing === "new" ? undefined : (editing ?? undefined)}
          open={editing !== null}
          onOpenChange={(o) => !o && setEditing(null)}
        />
      )}
      <ConfirmDialog
        open={!!deactivating}
        onOpenChange={(o) => !o && setDeactivating(null)}
        title={`Deactivate ${deactivating?.name ?? "the department"}?`}
        confirmLabel="Deactivate department"
        tone="danger"
        onConfirm={async () => {
          if (!deactivating) return;
          try {
            await api.patch(`/departments/${deactivating.id}`, { is_active: false });
          } finally {
            void qc.invalidateQueries({ queryKey: adminKeys.departments });
          }
          toast.success(`${deactivating.name} deactivated`);
        }}
      >
        <p>
          It disappears from pickers, so nobody can book into it or add it to a doctor. Existing records keep it. You
          can reactivate it later.
        </p>
      </ConfirmDialog>
    </>
  );
}

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters.`)
    .transform((v) => (v === "" ? null : v));

const deptSchema = z.object({
  name: z.string().trim().min(2, "2 to 100 characters.").max(100, "2 to 100 characters."),
  code: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => DEPT_CODE.test(v), "2 to 10 letters or digits, starting with a letter."),
  description: optional(500),
  location: optional(100),
  phone: z
    .string()
    .trim()
    .refine(
      (v) => v === "" || PHONE_STAFF.test(v),
      "3 to 30 digits, spaces, brackets or dashes, optionally starting with +.",
    )
    .transform((v) => (v === "" ? null : v)),
  head_staff_id: z.string().transform((v) => (v === "" ? null : v)),
});
type DeptIn = z.input<typeof deptSchema>;
type DeptOut = z.output<typeof deptSchema>;
const DEPT_FIELDS = ["name", "code", "description", "location", "phone", "head_staff_id"] as const;

function deptForm(d?: Department): DeptIn {
  return {
    name: d?.name ?? "",
    code: d?.code ?? "",
    description: d?.description ?? "",
    location: d?.location ?? "",
    phone: d?.phone ?? "",
    head_staff_id: d?.head_staff_id ?? "",
  };
}

function DepartmentDialog({
  department,
  open,
  onOpenChange,
}: {
  department?: Department;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const staff = useAllStaff(false, open);
  const [topError, setTopError] = useState<unknown>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<DeptIn, unknown, DeptOut>({ resolver: zodResolver(deptSchema), defaultValues: deptForm(department) });

  const headOptions = useMemo(() => {
    const list = (staff.data ?? []).map((s) => ({ id: s.id, label: `${s.full_name} (${s.employee_number})` }));
    if (department?.head_staff_id && !list.some((o) => o.id === department.head_staff_id)) {
      list.unshift({ id: department.head_staff_id, label: department.head?.full_name ?? "Current head" });
    }
    return list.sort((a, b) => a.label.localeCompare(b.label));
  }, [staff.data, department]);

  const onSubmit = async (v: DeptOut) => {
    setTopError(null);
    try {
      if (!department) {
        const body = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null));
        const created = await api.post<Department>("/departments", body);
        toast.success(`${created.name} added`);
      } else {
        const original: DeptOut = {
          name: department.name,
          code: department.code,
          description: department.description,
          location: department.location,
          phone: department.phone,
          head_staff_id: department.head_staff_id,
        };
        const diff = Object.fromEntries(
          Object.entries(v).filter(([k, x]) => (original[k as keyof DeptOut] ?? null) !== (x ?? null)),
        );
        if (Object.keys(diff).length) await api.patch(`/departments/${department.id}`, diff);
        toast.success("Department saved");
      }
      void qc.invalidateQueries({ queryKey: adminKeys.departments });
      onOpenChange(false);
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        void qc.invalidateQueries({ queryKey: adminKeys.departments });
        setTopError(await lostWriteError(qc));
        return;
      }
      setTopError(serverFormError(err, setError, DEPT_FIELDS));
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={department ? `Edit ${department.name}` : "New department"}
      size="lg"
      dismissable={!isSubmitting}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="dept-form"
            variant="primary"
            loading={isSubmitting}
            disabled={!!department && !isDirty}
          >
            {department ? "Save department" : "Add department"}
          </Button>
        </>
      }
    >
      <Box
        component="form"
        id="dept-form"
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        sx={{ "& > :not(:last-child)": { mb: 2 } }}
      >
        <FormError error={topError} />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "repeat(3, minmax(0, 1fr))" } }}>
          <Field
            label="Name"
            htmlFor="dept-name"
            error={errors.name?.message}
            required
            sx={{ gridColumn: { sm: "span 2 / span 2" } }}
          >
            <Input {...fieldAria("dept-name", errors.name?.message)} maxLength={100} autoFocus {...register("name")} />
          </Field>
          <Field label="Code" htmlFor="dept-code" error={errors.code?.message} hint="Like CARD or ENT2." required>
            <Input
              {...fieldAria("dept-code", errors.code?.message, true)}
              sx={{ fontFamily: "'Roboto Mono', ui-monospace, SFMono-Regular, monospace", textTransform: "uppercase" }}
              maxLength={10}
              autoComplete="off"
              {...register("code")}
            />
          </Field>
          <Field label="Location" htmlFor="dept-location" error={errors.location?.message} optional>
            <Input
              {...fieldAria("dept-location", errors.location?.message)}
              maxLength={100}
              {...register("location")}
            />
          </Field>
          <Field label="Phone" htmlFor="dept-phone" error={errors.phone?.message} optional>
            <Input
              {...fieldAria("dept-phone", errors.phone?.message)}
              type="tel"
              maxLength={30}
              {...register("phone")}
            />
          </Field>
          <Field
            label="Head of department"
            htmlFor="dept-head"
            error={errors.head_staff_id?.message ?? (staff.error ? "Couldn't load the staff list." : undefined)}
            hint={can("staff:read") ? "Active staff only." : "Choosing a head needs the staff:read permission."}
            optional
          >
            <Select
              {...fieldAria("dept-head", errors.head_staff_id?.message, true)}
              disabled={!can("staff:read")}
              {...register("head_staff_id")}
            >
              <option value="">No head</option>
              {headOptions.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Description"
            htmlFor="dept-description"
            error={errors.description?.message}
            optional
            sx={{ gridColumn: { sm: "span 3 / span 3" } }}
          >
            <Textarea
              {...fieldAria("dept-description", errors.description?.message)}
              rows={2}
              maxLength={500}
              {...register("description")}
            />
          </Field>
        </Box>
      </Box>
    </Dialog>
  );
}

/* -------------------------------------------------------- specializations */

function SpecializationsTab() {
  const qc = useQueryClient();
  const { can } = useAuth();
  const manage = can("departments:manage");
  const [q, setQ] = useState("");
  const [showInactive, setShowInactive] = useState(true);
  const { data, error, refetch } = useAdminSpecializations(manage && showInactive);
  const [editing, setEditing] = useState<Specialization | "new" | null>(null);
  const [deactivating, setDeactivating] = useState<Specialization | null>(null);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data ?? [])
      .filter((s) => !needle || s.name.toLowerCase().includes(needle))
      .sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.name.localeCompare(b.name));
  }, [data, q]);

  const reactivate = async (s: Specialization) => {
    try {
      await api.patch(`/specializations/${s.id}`, { is_active: true });
      toast.success(`${s.name} reactivated`);
    } catch (e) {
      toast.error(isApiError(e) ? e.detail : "Couldn't reactivate the specialization.");
    } finally {
      void qc.invalidateQueries({ queryKey: adminKeys.specializations });
    }
  };

  return (
    <>
      <Toolbar>
        <SearchInput
          label="Search specializations"
          value={q}
          onChange={setQ}
          placeholder="Name"
          sx={{ width: "100%", maxWidth: "384px" }}
        />
        {manage && (
          <Checkbox
            sx={{ pb: 1.25 }}
            label="Show inactive"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
          />
        )}
        {manage && (
          <Button
            variant="primary"
            sx={{ ml: "auto" }}
            icon={<AddRounded sx={{ fontSize: 16 }} />}
            onClick={() => setEditing("new")}
          >
            New specialization
          </Button>
        )}
      </Toolbar>

      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : !data ? (
        <LoadingBlock label="Loading specializations" />
      ) : rows.length === 0 ? (
        <EmptyState title={q ? `No specialization matches “${q}”` : "No specializations yet"} />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>Name</TH>
              <TH>Description</TH>
              <TH>Status</TH>
              {manage && (
                <TH sx={{ width: "40px" }}>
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
                    Actions
                  </Box>
                </TH>
              )}
            </tr>
          </THead>
          <TBody>
            {rows.map((s) => (
              <TR key={s.id} muted={!s.is_active}>
                <TD sx={{ fontWeight: 500 }}>{s.name}</TD>
                <TD sx={{ color: "text.secondary" }}>
                  {s.description ?? (
                    <Box component="span" sx={{ color: "text.muted" }}>
                      –
                    </Box>
                  )}
                </TD>
                <TD>
                  <ActiveStatusMark active={s.is_active} />
                </TD>
                {manage && (
                  <TD>
                    <Menu
                      trigger={
                        <IconButton label={`Actions for ${s.name}`}>
                          <MoreHorizRounded sx={{ fontSize: 16 }} />
                        </IconButton>
                      }
                    >
                      <MenuItem onSelect={() => setEditing(s)}>Edit details</MenuItem>
                      {s.is_active ? (
                        <MenuItem danger onSelect={() => setDeactivating(s)}>
                          Deactivate specialization
                        </MenuItem>
                      ) : (
                        <MenuItem onSelect={() => void reactivate(s)}>Reactivate specialization</MenuItem>
                      )}
                    </Menu>
                  </TD>
                )}
              </TR>
            ))}
          </TBody>
        </Table>
      )}

      {manage && (
        <SpecializationDialog
          key={editing === "new" ? "new" : (editing?.id ?? "closed")}
          specialization={editing === "new" ? undefined : (editing ?? undefined)}
          open={editing !== null}
          onOpenChange={(o) => !o && setEditing(null)}
        />
      )}
      <ConfirmDialog
        open={!!deactivating}
        onOpenChange={(o) => !o && setDeactivating(null)}
        title={`Deactivate ${deactivating?.name ?? "the specialization"}?`}
        confirmLabel="Deactivate specialization"
        tone="danger"
        onConfirm={async () => {
          if (!deactivating) return;
          try {
            await api.patch(`/specializations/${deactivating.id}`, { is_active: false });
          } finally {
            void qc.invalidateQueries({ queryKey: adminKeys.specializations });
          }
          toast.success(`${deactivating.name} deactivated`);
        }}
      >
        <p>It can no longer be added to doctors. Doctors who have it keep it. You can reactivate it later.</p>
      </ConfirmDialog>
    </>
  );
}

const specSchema = z.object({
  name: z.string().trim().min(2, "2 to 100 characters.").max(100, "2 to 100 characters."),
  description: optional(500),
});
type SpecIn = z.input<typeof specSchema>;
type SpecOut = z.output<typeof specSchema>;

function SpecializationDialog({
  specialization,
  open,
  onOpenChange,
}: {
  specialization?: Specialization;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const qc = useQueryClient();
  const [topError, setTopError] = useState<unknown>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<SpecIn, unknown, SpecOut>({
    resolver: zodResolver(specSchema),
    defaultValues: { name: specialization?.name ?? "", description: specialization?.description ?? "" },
  });

  const onSubmit = async (v: SpecOut) => {
    setTopError(null);
    try {
      if (!specialization) {
        await api.post<Specialization>("/specializations", {
          name: v.name,
          description: v.description ?? undefined,
        });
        toast.success(`${v.name} added`);
      } else {
        const diff: Record<string, unknown> = {};
        if (v.name !== specialization.name) diff.name = v.name;
        if (v.description !== (specialization.description ?? null)) diff.description = v.description;
        if (Object.keys(diff).length) await api.patch(`/specializations/${specialization.id}`, diff);
        toast.success("Specialization saved");
      }
      void qc.invalidateQueries({ queryKey: adminKeys.specializations });
      onOpenChange(false);
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        void qc.invalidateQueries({ queryKey: adminKeys.specializations });
        setTopError(await lostWriteError(qc));
        return;
      }
      setTopError(serverFormError(err, setError, ["name", "description"]));
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={specialization ? `Edit ${specialization.name}` : "New specialization"}
      dismissable={!isSubmitting}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="spec-form"
            variant="primary"
            loading={isSubmitting}
            disabled={!!specialization && !isDirty}
          >
            {specialization ? "Save specialization" : "Add specialization"}
          </Button>
        </>
      }
    >
      <Box
        component="form"
        id="spec-form"
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        sx={{ "& > :not(:last-child)": { mb: 2 } }}
      >
        <FormError error={topError} />
        <Field label="Name" htmlFor="spec-name" error={errors.name?.message} required>
          <Input {...fieldAria("spec-name", errors.name?.message)} maxLength={100} autoFocus {...register("name")} />
        </Field>
        <Field label="Description" htmlFor="spec-description" error={errors.description?.message} optional>
          <Textarea
            {...fieldAria("spec-description", errors.description?.message)}
            rows={2}
            maxLength={500}
            {...register("description")}
          />
        </Field>
      </Box>
    </Dialog>
  );
}
