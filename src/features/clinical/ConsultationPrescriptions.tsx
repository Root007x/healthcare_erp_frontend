"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import type { Prescription } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Button, ButtonLink, ErrorNotice, LoadingBlock, Section } from "@/components/ui";
import { cn } from "@/lib/cn";
import { useConsultationPrescriptions } from "./api";
import { PrescribeDialog, type PrescribingPatient } from "./PrescribeDialog";
import {
  CancelPrescriptionDialog,
  PrescriptionItemsTable,
  PrescriptionMeta,
  PrescriptionStatusMark,
  useDialogTarget,
} from "./shared";

/** Prescriptions on this consultation, oldest first (guide 3.8). */
export function ConsultationPrescriptions({
  consultationId,
  patient,
  canPrescribe,
}: {
  consultationId: string;
  patient: PrescribingPatient;
  /** The appointment's doctor, the consultation's author, with prescriptions:write and medicines:read. */
  canPrescribe: boolean;
}) {
  const { user, can } = useAuth();
  const { data, error, refetch } = useConsultationPrescriptions(consultationId);
  const [prescribing, setPrescribing] = useState(false);
  const cancel = useDialogTarget<Prescription>();

  return (
    <Section
      title="Prescriptions"
      actions={
        canPrescribe ? (
          <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setPrescribing(true)}>
            Prescribe
          </Button>
        ) : undefined
      }
    >
      {error ? (
        <ErrorNotice compact error={error} onRetry={() => refetch()} />
      ) : !data ? (
        <LoadingBlock label="Loading prescriptions" className="py-6" />
      ) : data.length === 0 ? (
        <p className="text-sm text-ink-3">No prescriptions on this consultation.</p>
      ) : (
        <ol className="space-y-5">
          {data.map((p, i) => {
            const mayCancel =
              p.status === "active" && can("prescriptions:write") && !!user && p.issued_by.id === user.id;
            return (
              <li key={p.id} className={cn("border-t border-rule pt-4 first:border-t-0 first:pt-0", p.status === "cancelled" && "text-ink-3")}>
                <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="flex flex-wrap items-center gap-x-3 font-semibold text-ink">
                      Prescription {i + 1}
                      <PrescriptionStatusMark status={p.status} />
                    </h3>
                    <PrescriptionMeta prescription={p} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {mayCancel && (
                      <Button size="sm" variant="quiet-danger" onClick={() => cancel.open(p)}>
                        Cancel prescription
                      </Button>
                    )}
                    <ButtonLink size="sm" href={`/prescriptions/${p.id}`}>
                      Open to print
                    </ButtonLink>
                  </div>
                </div>
                <PrescriptionItemsTable items={p.items} />
                {p.notes && <p className="mt-2 whitespace-pre-wrap text-sm text-ink-2">Notes: {p.notes}</p>}
              </li>
            );
          })}
        </ol>
      )}

      {prescribing && (
        <PrescribeDialog consultationId={consultationId} patient={patient} onClose={() => setPrescribing(false)} />
      )}
      {cancel.target && <CancelPrescriptionDialog prescription={cancel.target} {...cancel.props} />}
    </Section>
  );
}
