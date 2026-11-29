"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { UserPlus } from "lucide-react";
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
            <ButtonLink href="/patients/new" variant="primary" icon={<UserPlus className="size-4" />}>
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
        className="mb-5 max-w-xl"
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
          {q ? "Check the spelling or try the phone number. If they're new, register them." : "Registered patients appear here, newest first."}
        </EmptyState>
      ) : (
        <div className={isFetching ? "opacity-70 transition-opacity" : undefined}>
          <p className="mb-2 text-sm text-ink-3">{q ? "Matches, newest registration first" : "Newest registrations"}</p>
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
                  <TD className="font-semibold">
                    <Link href={`/patients/${p.id}`} className="hover:underline">
                      {p.full_name}
                    </Link>
                  </TD>
                  <TD>{sexLabel[p.sex]}</TD>
                  <TD align="right">{p.age ?? "–"}</TD>
                  <TD>
                    <DayText day={p.date_of_birth} />
                    {p.dob_is_estimated && <span className="ml-1 text-xs text-ink-3">est.</span>}
                  </TD>
                  <TD className="tabular">{p.phone ?? <span className="text-ink-3">–</span>}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="patients" />
        </div>
      )}
    </>
  );
}
