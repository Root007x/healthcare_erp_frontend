"use client";

import { useState } from "react";
import type { UseFormReturn } from "react-hook-form";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { PrescriptionTemplate } from "@/api/types";
import { Button, Dialog, Field, FormError, Input, Notice, Select, TextLink } from "@/components/ui";
import { medicineLabel } from "@/lib/medicine";
import type { PrescribeInput, PrescribeItemInput, PrescribeOutput } from "./prescriptionForm";
import { invalidateTemplates, templateBody, templateItemToForm, templateNameProblem, useMyTemplates } from "./templates";
import Box from "@mui/material/Box";
import BookmarkAddRounded from "@mui/icons-material/BookmarkAddRounded";

/**
 * "Use template" (guide 3.8): fills the prescribe form with a template's items and
 * notes, after saying what it replaces. A template naming a medicine taken out of use
 * (`usable` false) is used without those, said first.
 */
export function UseTemplate({ onApply }: { onApply: (items: PrescribeItemInput[], notes: string) => void }) {
  const { data, error } = useMyTemplates();
  const [pendingId, setPendingId] = useState("");
  const pending = data?.find((t) => t.id === pendingId) ?? null;

  if (error || !data) return null;
  if (data.length === 0) {
    return (
      <Box component="p" sx={{ m: 0, fontSize: "0.875rem", color: "text.secondary" }}>
        No templates yet. Fill in a prescription you write often and save it as a template, or manage them in{" "}
        <TextLink href="/prescriptions/templates">My templates</TextLink>.
      </Box>
    );
  }
  const left = pending ? pending.items.filter((i) => !i.medicine_active) : [];
  const usable = pending ? pending.items.filter((i) => i.medicine_active) : [];
  const apply = (t: PrescriptionTemplate) => {
    onApply(usable.map(templateItemToForm), t.notes ?? "");
    toast.success(`Filled from "${t.name}". Check the doses before issuing.`);
    setPendingId("");
  };

  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 1.5 } }}>
      <Field label="Use a template" htmlFor="rx-template" optional sx={{ maxWidth: "420px" }}>
        <Select id="rx-template" value={pendingId} onChange={(e) => setPendingId(e.target.value)}>
          <option value="">Choose a template</option>
          {data.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
              {t.usable ? "" : " (needs a change)"}
            </option>
          ))}
        </Select>
      </Field>
      {pending && (
        <Notice
          tone={pending.usable ? "info" : "caution"}
          title={pending.usable ? `Use "${pending.name}"?` : `"${pending.name}" names medicines no longer in use`}
        >
          <Box sx={{ "& > :not(:last-child)": { mb: 1 } }}>
            {!pending.usable && (
              <Box component="p" sx={{ m: 0 }}>
                {left.map((i) => medicineLabel(i.medicine)).join(", ")} can&apos;t be prescribed any more and will be left
                out. Add a replacement after, and change the template in My templates.
              </Box>
            )}
            <Box component="p" sx={{ m: 0 }}>
              {usable.length === 0
                ? "Nothing in it can be prescribed now."
                : `It fills ${usable.length} ${usable.length === 1 ? "medicine" : "medicines"}${pending.notes ? " and the notes" : ""}, replacing what's entered. The safety checks still run when you issue.`}
            </Box>
            <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
              <Button size="sm" variant="primary" onClick={() => apply(pending)} disabledReason={usable.length === 0 ? "Nothing left to use." : null}>
                {pending.usable ? "Use it" : "Use the rest"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setPendingId("")}>
                Not now
              </Button>
            </Box>
          </Box>
        </Notice>
      )}
    </Box>
  );
}

/** "Save as template": the form's current items and notes, under a name of the doctor's. */
export function SaveAsTemplate({ form }: { form: UseFormReturn<PrescribeInput, unknown, PrescribeOutput> }) {
  const qc = useQueryClient();
  const [values, setValues] = useState<PrescribeOutput | null>(null);
  const [name, setName] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const problem = templateNameProblem(name);

  const close = () => {
    if (busy) return;
    setValues(null);
    setName("");
    setTouched(false);
    setError(null);
  };
  const save = async () => {
    setTouched(true);
    if (!values || problem) return;
    setBusy(true);
    setError(null);
    try {
      const t = await api.post<PrescriptionTemplate>("/prescription-templates", templateBody(name, values));
      void invalidateTemplates(qc);
      toast.success(`Saved as template "${t.name}"`);
      setBusy(false);
      close();
    } catch (err) {
      // Resending can't duplicate it: the same name is a 409. Refresh so My templates shows the truth.
      if (isApiError(err) && err.networkError) void invalidateTemplates(qc);
      setError(err);
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        icon={<BookmarkAddRounded sx={{ fontSize: 16 }} aria-hidden />}
        // Only a complete, valid set of items is worth keeping: check the form first.
        onClick={() => void form.handleSubmit((v) => setValues(v))()}
      >
        Save as template
      </Button>
      <Dialog
        open={!!values}
        onOpenChange={(o) => !o && close()}
        dismissable={!busy}
        size="sm"
        title="Save as template"
        description={
          values
            ? `${values.items.length} ${values.items.length === 1 ? "medicine" : "medicines"}${values.notes ? " and the notes" : ""}, for you only. Nothing about this patient is kept.`
            : undefined
        }
        footer={
          <>
            <Button variant="ghost" onClick={close} disabled={busy}>
              Go back
            </Button>
            <Button variant="primary" onClick={save} loading={busy}>
              Save template
            </Button>
          </>
        }
      >
        <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
          <FormError error={error} />
          <Field label="Name" htmlFor="template-name" required error={touched ? (problem ?? undefined) : undefined} hint="For example, Fever, adult.">
            <Input id="template-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoFocus />
          </Field>
        </Box>
      </Dialog>
    </>
  );
}
