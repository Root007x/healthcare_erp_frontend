"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { usePatientPrescriptionList } from "@/api/prescriptions";
import type { Patient, Prescription } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  DateTimeText,
  EmptyState,
  ErrorNotice,
  Field,
  Ident,
  Input,
  LoadingBlock,
  PageHeader,
  SearchInput,
  Section,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  fieldAria,
} from "@/components/ui";
import { useDebounced } from "@/lib/hooks";
import { usePatientSearch } from "@/features/patients/api";
import { parsePrescriptionId } from "./shared";
import Box from "@mui/material/Box";

export function DispenseLookupPage() {
  return (
    <Guard all={["pharmacy:dispense"]}>
      <Lookup />
    </Guard>
  );
}

function Lookup() {
  const { canAll } = useAuth();
  const canSearchPatients = canAll("patients:read", "prescriptions:read");

  return (
    <>
      <PageHeader
        title="Dispensing"
        description="Open the prescription, check what remains to hand over, and dispense. An invoice is issued for exactly what you hand over."
      />
      <Box sx={{ maxWidth: "896px", "& > :not(:last-child)": { mb: 2.5 } }}>
        <ByPrescriptionId />
        {canSearchPatients ? (
          <ByPatient />
        ) : (
          <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
            Your account can&apos;t search patients, so open prescriptions by their id. If prescriptions reach the
            pharmacy without one, ask an administrator about patient search for your role.
          </Box>
        )}
      </Box>
    </>
  );
}

function ByPrescriptionId() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | undefined>();

  const open = () => {
    const id = parsePrescriptionId(value);
    if (!id) {
      setError("That isn't a prescription id. It looks like 3f6c1a52-8a6e-4f0e-9b7c-1d2e3f4a5b6c.");
      return;
    }
    setError(undefined);
    router.push(`/pharmacy/dispense/${id}`);
  };

  return (
    <Section
      title="Open a prescription"
      description="The id is printed on the prescription, with a barcode or QR code. Scan it, type it, or paste the link."
    >
      <Box
        component="form"
        onSubmit={(e) => {
          e.preventDefault();
          open();
        }}
        noValidate
        sx={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 1.5 }}
      >
        <Field
          label="Prescription id"
          htmlFor="rx-id"
          error={error}
          hint={
            <>
              Like <Ident>3f6c1a52-8a6e-4f0e-9b7c-1d2e3f4a5b6c</Ident>
            </>
          }
          sx={{ minWidth: "0px", flex: 1, flexBasis: "320px" }}
        >
          <Input
            {...fieldAria("rx-id", error, true)}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              if (error) setError(undefined);
            }}
            autoComplete="off"
            spellCheck={false}
            autoFocus
            sx={{ fontFamily: "'Roboto Mono', ui-monospace, SFMono-Regular, monospace" }}
          />
        </Field>
        <Button type="submit" variant="primary" sx={{ mt: 3.5 }}>
          Open prescription
        </Button>
      </Box>
    </Section>
  );
}

function ByPatient() {
  const router = useRouter();
  const [draft, setDraft] = useState("");
  const search = useDebounced(draft.trim(), 300);
  const [patient, setPatient] = useState<Patient | null>(null);

  return (
    <Section
      title="Find by patient"
      description="Search for the patient, then choose one of their active prescriptions."
    >
      {patient ? (
        <PatientPrescriptions
          patient={patient}
          onBack={() => setPatient(null)}
          onOpen={(rx) => router.push(`/pharmacy/dispense/${rx.id}`)}
        />
      ) : (
        <>
          <SearchInput
            label="Search patients"
            value={draft}
            onChange={setDraft}
            placeholder="Name, P-000123, phone or national ID"
            sx={{ mb: 2, maxWidth: "576px" }}
          />
          {search && <PatientResults search={search} onChoose={setPatient} />}
        </>
      )}
    </Section>
  );
}

function PatientResults({ search, onChoose }: { search: string; onChoose: (p: Patient) => void }) {
  const { data, error, isPending, isFetching, refetch } = usePatientSearch(search, 0, 10);
  if (error) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (isPending) return <LoadingBlock label="Finding patients" />;
  if (data.items.length === 0) {
    return (
      <EmptyState title={`No patient matches “${search}”`}>Check the spelling or try the patient number.</EmptyState>
    );
  }
  return (
    <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
      <Table>
        <THead>
          <tr>
            <TH>Number</TH>
            <TH>Name</TH>
            <TH>Age</TH>
            <TH>Phone</TH>
            <TH>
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
                Choose
              </Box>
            </TH>
          </tr>
        </THead>
        <TBody>
          {data.items.map((p) => (
            <TR key={p.id} onClick={() => onChoose(p)}>
              <TD>
                <Ident>{p.patient_number}</Ident>
              </TD>
              <TD sx={{ fontWeight: 500 }}>{p.full_name}</TD>
              <TD sx={{ fontVariantNumeric: "tabular-nums" }}>{p.age ?? "–"}</TD>
              <TD sx={{ fontVariantNumeric: "tabular-nums" }}>
                {p.phone ?? (
                  <Box component="span" sx={{ color: "text.muted" }}>
                    –
                  </Box>
                )}
              </TD>
              <TD align="right">
                <Button
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    onChoose(p);
                  }}
                >
                  Choose
                </Button>
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
      {data.total > data.items.length && (
        <Box component="p" sx={{ pt: 1, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
          Showing the first {data.items.length} of {data.total}. Narrow the search to find others.
        </Box>
      )}
    </Box>
  );
}

function PatientPrescriptions({
  patient,
  onBack,
  onOpen,
}: {
  patient: Patient;
  onBack: () => void;
  onOpen: (rx: Prescription) => void;
}) {
  const { data, error, isPending, isPlaceholderData, refetch } = usePatientPrescriptionList(patient.id);
  // The shared list keeps the previous patient's rows while the next loads: never show
  // them under this patient's name.
  const loading = isPending || isPlaceholderData;
  const active = (loading ? [] : (data ?? []))
    .filter((rx) => rx.status === "active")
    .sort((a, b) => b.issued_at.localeCompare(a.issued_at));

  return (
    <>
      <Box
        sx={{
          mb: 2,
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 1.5,
        }}
      >
        <p>
          <Box component="span" sx={{ fontWeight: 500 }}>
            {patient.full_name}
          </Box>{" "}
          <Ident sx={{ ml: 0.5, color: "text.secondary" }}>{patient.patient_number}</Ident>
        </p>
        <Button size="sm" variant="ghost" onClick={onBack}>
          Choose another patient
        </Button>
      </Box>
      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : loading ? (
        <LoadingBlock label="Loading prescriptions" />
      ) : active.length === 0 ? (
        <EmptyState title="No active prescriptions">Cancelled prescriptions can&apos;t be dispensed.</EmptyState>
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>Issued</TH>
              <TH>Doctor</TH>
              <TH>Medicines</TH>
              <TH>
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
                  Open
                </Box>
              </TH>
            </tr>
          </THead>
          <TBody>
            {active.map((rx) => (
              <TR key={rx.id} onClick={() => onOpen(rx)}>
                <TD>
                  <DateTimeText iso={rx.issued_at} />
                </TD>
                <TD>{rx.doctor.full_name}</TD>
                <TD sx={{ color: "text.secondary" }}>
                  {rx.items
                    .map((it) => `${it.medicine.name}${it.medicine.strength ? ` ${it.medicine.strength}` : ""}`)
                    .join(", ")}
                </TD>
                <TD align="right">
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpen(rx);
                    }}
                  >
                    Open
                  </Button>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
