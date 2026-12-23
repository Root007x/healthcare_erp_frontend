"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { admissionKeys, invalidateAdmissions, usePatientAdmissions } from "@/api/admissions";
import { api, isApiError } from "@/api/client";
import { useDoctors } from "@/api/lookups";
import type { Admission } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { bedName } from "@/components/inpatient";
import { LostWriteNotice } from "@/components/orders/LostWriteNotice";
import { Guard } from "@/components/shell/Guard";
import { Button, ButtonLink, ErrorNotice, Field, FormError, Notice, PageHeader, Section, Select, fieldAria } from "@/components/ui";
import { PatientPicker } from "@/features/patients/PatientPicker";
import { BedPicker } from "./BedPicker";
import Box from "@mui/material/Box";

/** Admit a patient to a free bed (guide 3.15, `admissions:manage`). */
export function AdmitPage() {
  return (
    <Guard all={["admissions:manage", "admissions:read"]}>
      <Admit />
    </Guard>
  );
}

function Admit() {
  const params = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const { can } = useAuth();
  const [patientId, setPatientId] = useState(params.get("patient") ?? "");
  const [doctorId, setDoctorId] = useState("");
  const [bedId, setBedId] = useState(params.get("bed") ?? "");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [lost, setLost] = useState(false);
  const doctors = useDoctors();
  const stays = usePatientAdmissions(patientId || null);
  const current = stays.data?.find((a) => a.status === "admitted");
  const problems = {
    patient: patientId ? undefined : "Choose the patient.",
    doctor: doctorId ? undefined : "Choose the doctor in charge.",
    bed: bedId ? undefined : "Choose a free bed.",
  };

  const submit = async () => {
    setTouched(true);
    if (problems.patient || problems.doctor || problems.bed) return;
    setBusy(true);
    setError(null);
    setLost(false);
    try {
      const a = await api.post<Admission>("/admissions", { patient_id: patientId, doctor_id: doctorId, bed_id: bedId });
      void invalidateAdmissions(qc, patientId);
      toast.success(`${a.patient.full_name} admitted as ${a.number}`, { description: a.bed ? bedName(a.bed) : undefined });
      router.push(`/admissions/${a.id}`);
    } catch (err) {
      setBusy(false);
      // Whatever went wrong, the board may have changed: a bed another desk took, or this
      // very admission if only the answer was lost (then the notice above shows the stay).
      void invalidateAdmissions(qc, patientId);
      if (isApiError(err) && err.networkError) setLost(true);
      else setError(err);
    }
  };

  const back = new URLSearchParams();
  if (bedId) back.set("bed", bedId);
  const returnTo = `/admissions/new${back.size ? `?${back}` : ""}`;

  return (
    <Box sx={{ maxWidth: 880 }}>
      <PageHeader title="Admit a patient" back={{ href: "/admissions", label: "Admissions" }} />
      <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
        {lost && <LostWriteNotice what="the patient was admitted" onDismiss={() => setLost(false)} />}
        <Section title="Patient">
          <PatientPicker value={patientId || null} onChange={(p) => { setPatientId(p?.id ?? ""); setError(null); }} registerReturnTo={returnTo} error={touched ? problems.patient : undefined} />
          {current && !busy && (
            <Notice
              tone="caution"
              sx={{ mt: 2 }}
              title="Already in hospital"
              action={
                <ButtonLink size="sm" href={`/admissions/${current.id}`}>
                  Open {current.number}
                </ButtonLink>
              }
            >
              {current.bed ? bedName(current.bed) : current.number}, under {current.doctor.full_name}. Move the patient there instead of
              admitting them again.
            </Notice>
          )}
          {stays.error && !stays.data && <ErrorNotice compact error={stays.error} onRetry={() => void qc.invalidateQueries({ queryKey: admissionKeys.patient(patientId) })} sx={{ mt: 2 }} />}
        </Section>
        <Section title="Doctor in charge">
          {can("staff:read") ? (
            <Field label="Doctor" htmlFor="admit-doctor" required error={touched ? problems.doctor : undefined}>
              <Select {...fieldAria("admit-doctor", touched ? problems.doctor : undefined)} value={doctorId} onChange={(e) => setDoctorId(e.target.value)} disabled={doctors.isPending} sx={{ maxWidth: 420 }}>
                <option value="">{doctors.isPending ? "Loading doctors…" : "Choose…"}</option>
                {(doctors.data ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.full_name}
                    {d.designation ? `, ${d.designation}` : ""}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <Notice tone="caution">Choosing a doctor needs the permission staff:read. Ask an administrator.</Notice>
          )}
          {doctors.error && !doctors.data && <ErrorNotice compact error={doctors.error} onRetry={() => doctors.refetch()} sx={{ mt: 1.5 }} />}
        </Section>
        <Section title="Bed" description="Free beds now. The days in it are billed when the patient is discharged.">
          <BedPicker name="admit-bed" value={bedId} onChange={setBedId} error={touched ? problems.bed : undefined} saving={busy} />
        </Section>
        <FormError error={error} />
        <Box sx={{ display: "flex", gap: 1, justifyContent: "flex-end" }}>
          <ButtonLink variant="ghost" href="/admissions">
            Cancel
          </ButtonLink>
          <Button variant="primary" onClick={() => void submit()} loading={busy} disabled={!!current}>
            Admit patient
          </Button>
        </Box>
      </Box>
    </Box>
  );
}
