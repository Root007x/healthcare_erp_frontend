"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Can } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  ButtonLink,
  DayText,
  EmptyState,
  ErrorNotice,
  Ident,
  LoadingBlock,
  PageHeader,
  Pagination,
  SearchInput,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { useDebounced, useOffset, useSearchParamState } from "@/lib/hooks";
import { sexLabel } from "@/lib/labels";
import { usePatientSearch } from "./api";
import Box from "@mui/material/Box";
import PersonAddRounded from "@mui/icons-material/PersonAddRounded";

const LIMIT = 25;

export function PatientsPage() {
  return (
    <Guard all={["patients:read"]}>
      <PatientSearch />
    </Guard>
  );
}

function PatientSearch() {
  const router = useRouter();
  const [q, setQ] = useSearchParamState("q");
  const [offset, setOffset] = useOffset();
  const [draft, setDraft] = useState(q);
  const search = useDebounced(draft.trim(), 300);

  useEffect(() => {
    if (search !== q) setQ(search, { offset: null });
  }, [search, q, setQ]);

  const { data, error, isPending, isFetching, refetch } = usePatientSearch(q, offset, LIMIT);

  return (
    <>
      <PageHeader
        title="Patients"
        description="Search before registering: by name, patient number, phone number written any way, or exact national ID."
        actions={
          <Can perm="patients:manage">
            <ButtonLink href="/patients/new" variant="primary" icon={<PersonAddRounded sx={{ fontSize: 16 }} />}>
              Register patient
            </ButtonLink>
          </Can>
        }
      />

      <SearchInput
        label="Search patients"
        value={draft}
        onChange={setDraft}
        placeholder="Name, P-000123, phone or national ID"
        sx={{ mb: 2.5, maxWidth: "576px" }}
        autoFocus
      />

      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Finding patients" />
      ) : data.items.length === 0 ? (
        <EmptyState
          title={q ? `No patient matches “${q}”` : "No patients registered yet"}
          action={
            <Can perm="patients:manage">
              <ButtonLink href="/patients/new" variant="primary">
                Register a new patient
              </ButtonLink>
            </Can>
          }
        >
          {q
            ? "Check the spelling or try the phone number. If they're new, register them."
            : "Registered patients appear here, newest first."}
        </EmptyState>
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          <Box component="p" sx={{ mb: 1, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
            {q ? "Matches, newest registration first" : "Newest registrations"}
          </Box>
          <Table>
            <THead>
              <tr>
                <TH>Number</TH>
                <TH>Name</TH>
                <TH>Sex</TH>
                <TH align="right">Age</TH>
                <TH>Born</TH>
                <TH>Phone</TH>
              </tr>
            </THead>
            <TBody>
              {data.items.map((p) => (
                <TR key={p.id} onClick={() => router.push(`/patients/${p.id}`)}>
                  <TD>
                    <Ident>{p.patient_number}</Ident>
                  </TD>
                  <TD sx={{ fontWeight: 500 }}>
                    <Box
                      component={Link}
                      href={`/patients/${p.id}`}
                      sx={{ "&:hover": { textDecoration: "underline" } }}
                    >
                      {p.full_name}
                    </Box>
                  </TD>
                  <TD>{sexLabel[p.sex]}</TD>
                  <TD align="right">{p.age ?? "–"}</TD>
                  <TD>
                    <DayText day={p.date_of_birth} />
                    {p.dob_is_estimated && (
                      <Box
                        component="span"
                        sx={{ ml: 0.5, fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}
                      >
                        est.
                      </Box>
                    )}
                  </TD>
                  <TD sx={{ fontVariantNumeric: "tabular-nums" }}>
                    {p.phone ?? (
                      <Box component="span" sx={{ color: "text.muted" }}>
                        –
                      </Box>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="patients" />
        </Box>
      )}
    </>
  );
}
