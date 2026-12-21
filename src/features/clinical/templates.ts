"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { PrescriptionTemplate, PrescriptionTemplateItem } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { medicineLabel } from "@/lib/medicine";
import type { PrescribeItemInput, PrescribeOutput } from "./prescriptionForm";

/**
 * The signed-in user's prescription templates (guide 3.8): personal, so the key carries
 * the user id and nobody else's cached list shows after a switch of account.
 */
export const templateKeys = {
  all: ["prescription-templates"] as const,
  mine: (userId: string) => ["prescription-templates", userId] as const,
};

export function useMyTemplates(enabled = true) {
  const { user, can } = useAuth();
  return useQuery({
    queryKey: templateKeys.mine(user?.id ?? ""),
    queryFn: ({ signal }) => api.get<PrescriptionTemplate[]>("/prescription-templates", undefined, signal),
    enabled: enabled && !!user && can("prescriptions:write"),
    staleTime: 60_000,
  });
}

export const invalidateTemplates = (qc: QueryClient) => qc.invalidateQueries({ queryKey: templateKeys.all });

/** A template item as a row of the prescribe form: `medicine.id` becomes `medicine_id`, the rest copies. */
export function templateItemToForm(item: PrescriptionTemplateItem): PrescribeItemInput {
  return {
    medicine_id: item.medicine.id,
    medicine_label: medicineLabel(item.medicine),
    medicine_generic: item.medicine.generic_name ?? "",
    medicine_form: item.medicine.form ?? "",
    dose: item.dose,
    route: item.route,
    frequency: item.frequency,
    duration_days: item.duration_days === null ? "" : String(item.duration_days),
    quantity: String(item.quantity),
    instructions: item.instructions ?? "",
  };
}

/** The body of `POST`/`PUT /prescription-templates`. */
export function templateBody(name: string, v: PrescribeOutput) {
  return {
    name: name.trim(),
    notes: v.notes,
    items: v.items.map((it) => ({
      medicine_id: it.medicine_id,
      dose: it.dose,
      route: it.route,
      frequency: it.frequency,
      duration_days: it.duration_days,
      quantity: it.quantity,
      instructions: it.instructions,
    })),
  };
}

export const templateNameProblem = (name: string) => {
  const n = name.trim().length;
  return n < 2 ? "Name it, at least 2 characters." : n > 100 ? "Keep it under 100 characters." : null;
};
