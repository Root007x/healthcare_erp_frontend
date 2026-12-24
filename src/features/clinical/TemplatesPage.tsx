"use client";

import { useRef, useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { PrescriptionTemplate } from "@/api/types";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  ConfirmDialog,
  DateTimeText,
  Dialog,
  EmptyState,
  ErrorNotice,
  Field,
  FormError,
  Input,
  LoadingBlock,
  PageHeader,
  Section,
  StatusMark,
  Textarea,
  fieldAria,
} from "@/components/ui";
import { applyServerErrors, preventEnterSubmit } from "@/lib/forms";
import { durationText, medicineLabel } from "@/lib/medicine";
import { routeLabel } from "@/lib/labels";
import { PrescribeItem } from "./PrescribeDialog";
import { MAX_ITEMS, PRESCRIBE_FIELDS, emptyItem, prescribeSchema, type PrescribeInput, type PrescribeOutput } from "./prescriptionForm";
import { invalidateTemplates, templateBody, templateItemToForm, templateNameProblem, useMyTemplates } from "./templates";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";

export function TemplatesPage() {
  return (
    <Guard all={["prescriptions:write"]}>
      <Templates />
    </Guard>
  );
}

function Templates() {
  const qc = useQueryClient();
  const { data, error, refetch } = useMyTemplates();
  const [editing, setEditing] = useState<PrescriptionTemplate | "new" | null>(null);
  const [deleting, setDeleting] = useState<PrescriptionTemplate | null>(null);

  const remove = async () => {
    if (!deleting) return;
    try {
      await api.delete(`/prescription-templates/${deleting.id}`);
      toast.success(`Template "${deleting.name}" deleted`);
    } finally {
      // Also after an error: a lost answer may have saved it.
      void invalidateTemplates(qc);
    }
    setDeleting(null);
  };

  return (
    <>
      <PageHeader
        title="My prescription templates"
        description="Your own sets of medicines, used from the prescribe form. Nobody else sees them, and they hold nothing about patients."
        actions={
          <Button variant="primary" icon={<AddRounded sx={{ fontSize: 16 }} aria-hidden />} onClick={() => setEditing("new")}>
            New template
          </Button>
        }
      />
      {error && !data ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : !data ? (
        <LoadingBlock label="Loading your templates" />
      ) : data.length === 0 ? (
        <EmptyState title="No templates yet">
          Make one here, or fill in a prescription and choose &ldquo;Save as template&rdquo;.
        </EmptyState>
      ) : (
        <Box sx={{ maxWidth: "960px", "& > :not(:last-child)": { mb: 2 } }}>
          {data.map((t) => (
            <Section
              key={t.id}
              title={t.name}
              description={
                <>
                  Changed <DateTimeText iso={t.updated_at} />
                </>
              }
              actions={
                <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
                  {!t.usable && <StatusMark tone="caution">Needs a change</StatusMark>}
                  <Button size="sm" onClick={() => setEditing(t)} aria-label={`Change ${t.name}`}>
                    Change
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setDeleting(t)} aria-label={`Delete ${t.name}`}>
                    Delete
                  </Button>
                </Box>
              }
            >
              <Box component="ol" sx={{ m: 0, pl: 2.5, "& > :not(:last-child)": { mb: 0.5 } }}>
                {t.items.map((i) => (
                  <Box component="li" key={i.position} sx={{ color: i.medicine_active ? undefined : "text.muted" }}>
                    <Box component="span" sx={{ fontWeight: 500, textDecoration: i.medicine_active ? undefined : "line-through" }}>
                      {medicineLabel(i.medicine)}
                    </Box>
                    {" · "}
                    {i.dose}, {routeLabel[i.route]}, {i.frequency}, {durationText(i.duration_days)}, {i.quantity} units
                    {i.instructions ? ` · ${i.instructions}` : ""}
                    {!i.medicine_active && (
                      <Box component="span" sx={{ color: "warning.main" }}>
                        {" "}
                        (no longer in use: replace or remove it)
                      </Box>
                    )}
                  </Box>
                ))}
              </Box>
              {t.notes && (
                <Box component="p" sx={{ m: 0, mt: 1, fontSize: "0.875rem", color: "text.secondary", whiteSpace: "pre-wrap" }}>
                  Notes: {t.notes}
                </Box>
              )}
            </Section>
          ))}
        </Box>
      )}

      {editing && <TemplateEditor template={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={deleting ? `Delete "${deleting.name}"?` : "Delete"}
        consequence="Prescriptions already issued from it don't change. It can't be undone."
        confirmLabel="Delete template"
        tone="danger"
        onConfirm={remove}
      />
    </>
  );
}

/** New or changed: `PUT` replaces the name, notes and every item (guide 3.8). */
function TemplateEditor({ template, onClose }: { template: PrescriptionTemplate | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(template?.name ?? "");
  const [nameTouched, setNameTouched] = useState(false);
  const [topError, setTopError] = useState<string | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const form = useForm<PrescribeInput, unknown, PrescribeOutput>({
    resolver: zodResolver(prescribeSchema),
    // Medicines no longer in use are left out: the server refuses to save them.
    defaultValues: {
      items: (() => {
        const kept = template?.items.filter((i) => i.medicine_active).map(templateItemToForm) ?? [];
        return kept.length ? kept : [emptyItem()];
      })(),
      notes: template?.notes ?? "",
    },
  });
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = form;
  const items = useFieldArray({ control, name: "items" });
  const nameProblem = templateNameProblem(name);
  const dropped = template?.items.filter((i) => !i.medicine_active) ?? [];

  const onSubmit = async (v: PrescribeOutput) => {
    setNameTouched(true);
    if (nameProblem) return;
    setTopError(null);
    try {
      const body = templateBody(name, v);
      const saved = template
        ? await api.put<PrescriptionTemplate>(`/prescription-templates/${template.id}`, body)
        : await api.post<PrescriptionTemplate>("/prescription-templates", body);
      void invalidateTemplates(qc);
      toast.success(template ? `Template "${saved.name}" saved` : `Template "${saved.name}" made`);
      onClose();
    } catch (err) {
      if (isApiError(err) && err.networkError) void invalidateTemplates(qc);
      setTopError(applyServerErrors(err, setError, PRESCRIBE_FIELDS));
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      size="xl"
      title={template ? `Change "${template.name}"` : "New template"}
      dismissable={!isSubmitting}
      confirmDiscard={isDirty || name !== (template?.name ?? "")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Go back
          </Button>
          <Button variant="primary" type="submit" form="template-form" loading={isSubmitting}>
            Save template
          </Button>
        </>
      }
    >
      <Box
        component="form"
        id="template-form"
        onSubmit={handleSubmit(onSubmit, () => setNameTouched(true))}
        onKeyDown={preventEnterSubmit}
        noValidate
        sx={{ "& > :not(:last-child)": { mb: 2 } }}
      >
        <FormError message={topError} />
        {dropped.length > 0 && (
          <Box component="p" sx={{ m: 0, color: "warning.main" }} role="status">
            Left out because no longer in use: {dropped.map((i) => medicineLabel(i.medicine)).join(", ")}. Add a replacement
            if needed, then save.
          </Box>
        )}
        <Field label="Name" htmlFor="tpl-name" required error={nameTouched ? (nameProblem ?? undefined) : undefined} sx={{ maxWidth: "420px" }}>
          <Input id="tpl-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
        </Field>
        <Box component="ol" sx={{ "& > :not(:last-child)": { mb: 1.5 } }}>
          {items.fields.map((f, i) => (
            <li key={f.id}>
              <PrescribeItem form={form} index={i} canRemove={items.fields.length > 1} onRemove={() => items.remove(i)} />
            </li>
          ))}
        </Box>
        <Button
          ref={addRef}
          size="sm"
          icon={<AddRounded sx={{ fontSize: 16 }} aria-hidden />}
          onClick={() => items.append(emptyItem(), { shouldFocus: true, focusName: `items.${items.fields.length}.medicine_id` })}
          disabledReason={items.fields.length >= MAX_ITEMS ? `Up to ${MAX_ITEMS} medicines.` : null}
        >
          Add another medicine
        </Button>
        <Field label="Notes" htmlFor="tpl-notes" error={errors.notes?.message} optional>
          <Textarea {...fieldAria("tpl-notes", errors.notes?.message)} {...register("notes")} rows={2} maxLength={1000} />
        </Field>
      </Box>
    </Dialog>
  );
}
