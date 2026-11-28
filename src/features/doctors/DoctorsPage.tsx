"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useDepartments, useDoctors, useSpecializations } from "@/api/lookups";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  ButtonLink,
  EmptyState,
  ErrorNotice,
  Field,
  Ident,
  LoadingBlock,
  PageHeader,
  SearchInput,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  Toolbar,
  TR,
} from "@/components/ui";
import { useDebounced, useSearchParamState } from "@/lib/hooks";

export function DoctorsPage() {
  return (
    <Guard all={["staff:read"]}>
      <Directory />
    </Guard>
  );
}

function Directory() {
  const { can } = useAuth();
  const [q, setQ] = useSearchParamState("q");
  const [specialization, setSpecialization] = useSearchParamState("specialization");
  const [department, setDepartment] = useSearchParamState("department");
  const [draft, setDraft] = useState(q);
  const search = useDebounced(draft.trim(), 300);

  useEffect(() => {
    if (search !== q) setQ(search);
  }, [search, q, setQ]);

  const specs = useSpecializations();
  const depts = useDepartments();
  const { data, error, isPending, isFetching, refetch } = useDoctors({
    ...(specialization ? { specialization_id: specialization } : {}),
    ...(department ? { department_id: department } : {}),
    ...(q ? { search: q } : {}),
  });

  const canSchedule = can("schedules:read");
  const canBook = can("appointments:manage");
  const filtered = !!(q || specialization || department);

  return (
    <>
      <PageHeader
        title="Doctors"
        description="Active doctors, their specializations and the departments they see patients in."
      />

      <Toolbar>
        <SearchInput
          label="Search doctors"
          value={draft}
          onChange={setDraft}
          placeholder="Name"
          className="w-full sm:w-72"
        />
        {can("departments:read") && (
          <>
            <Field label="Specialization" htmlFor="doc-spec" className="w-full sm:w-56">
              <Select id="doc-spec" value={specialization} onChange={(e) => setSpecialization(e.target.value)}>
                <option value="">Any specialization</option>
                {specs.data?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Practice department" htmlFor="doc-dept" className="w-full sm:w-56">
              <Select id="doc-dept" value={department} onChange={(e) => setDepartment(e.target.value)}>
                <option value="">Any department</option>
                {depts.data?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
          </>
        )}
      </Toolbar>

      {error && !data ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Loading doctors" />
      ) : data.length === 0 ? (
        <EmptyState title={filtered ? "No doctor matches" : "No active doctors yet"}>
          {filtered
            ? "Clear a filter or check the spelling."
            : "Doctors are staff records with a doctor profile. An administrator adds them in the staff register."}
        </EmptyState>
      ) : (
        <div className={isFetching ? "opacity-70 transition-opacity" : undefined}>
          <p className="mb-2 tabular text-sm text-ink-3">
            {data.length} {data.length === 1 ? "doctor" : "doctors"}
          </p>
          <Table>
            <THead>
              <tr>
                <TH>Name</TH>
                <TH>Specializations</TH>
                <TH>Practice departments</TH>
                <TH>
                  <span className="sr-only">Actions</span>
                </TH>
              </tr>
            </THead>
            <TBody>
              {data.map((d) => (
                <TR key={d.id}>
                  <TD>
                    <span className="flex flex-col">
                      {canSchedule ? (
                        <Link href={`/doctors/${d.id}/schedule`} className="font-semibold hover:underline">
                          {d.full_name}
                        </Link>
                      ) : (
                        <span className="font-semibold">{d.full_name}</span>
                      )}
                      {(d.designation || d.employee_number) && (
                        <span className="text-xs text-ink-3">
                          {d.designation}
                          {d.designation && d.employee_number ? ", " : ""}
                          {d.employee_number && <Ident>{d.employee_number}</Ident>}
                        </span>
                      )}
                    </span>
                  </TD>
                  <TD>
                    {d.specializations.length ? (
                      d.specializations.map((s) => s.name).join(", ")
                    ) : (
                      <span className="text-ink-3">–</span>
                    )}
                  </TD>
                  <TD>
                    {d.departments.length ? (
                      d.departments.map((x) => x.name).join(", ")
                    ) : (
                      <span className="text-ink-3">–</span>
                    )}
                  </TD>
                  <TD>
                    <div className="flex justify-end gap-1.5">
                      {canSchedule && (
                        <ButtonLink href={`/doctors/${d.id}/schedule`} size="sm" variant="ghost">
                          Schedule
                        </ButtonLink>
                      )}
                      {canBook && (
                        <ButtonLink href={`/appointments/new?doctor=${d.id}`} size="sm">
                          Book
                        </ButtonLink>
                      )}
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
      )}
    </>
  );
}
