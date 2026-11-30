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
import Box from "@mui/material/Box";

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
          sx={{ width: { xs: "100%", sm: "288px" } }}
        />
        {can("departments:read") && (
          <>
            <Field label="Specialization" htmlFor="doc-spec" sx={{ width: { xs: "100%", sm: "224px" } }}>
              <Select id="doc-spec" value={specialization} onChange={(e) => setSpecialization(e.target.value)}>
                <option value="">Any specialization</option>
                {specs.data?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Practice department" htmlFor="doc-dept" sx={{ width: { xs: "100%", sm: "224px" } }}>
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
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          <Box
            component="p"
            sx={{
              mb: 1,
              fontVariantNumeric: "tabular-nums",
              fontSize: "0.875rem",
              lineHeight: "1.3rem",
              color: "text.muted",
            }}
          >
            {data.length} {data.length === 1 ? "doctor" : "doctors"}
          </Box>
          <Table>
            <THead>
              <tr>
                <TH>Name</TH>
                <TH>Specializations</TH>
                <TH>Practice departments</TH>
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
                    Actions
                  </Box>
                </TH>
              </tr>
            </THead>
            <TBody>
              {data.map((d) => (
                <TR key={d.id}>
                  <TD>
                    <Box component="span" sx={{ display: "flex", flexDirection: "column" }}>
                      {canSchedule ? (
                        <Box
                          component={Link}
                          href={`/doctors/${d.id}/schedule`}
                          sx={{ fontWeight: 500, "&:hover": { textDecoration: "underline" } }}
                        >
                          {d.full_name}
                        </Box>
                      ) : (
                        <Box component="span" sx={{ fontWeight: 500 }}>
                          {d.full_name}
                        </Box>
                      )}
                      {(d.designation || d.employee_number) && (
                        <Box component="span" sx={{ fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
                          {d.designation}
                          {d.designation && d.employee_number ? ", " : ""}
                          {d.employee_number && <Ident>{d.employee_number}</Ident>}
                        </Box>
                      )}
                    </Box>
                  </TD>
                  <TD>
                    {d.specializations.length ? (
                      d.specializations.map((s) => s.name).join(", ")
                    ) : (
                      <Box component="span" sx={{ color: "text.muted" }}>
                        –
                      </Box>
                    )}
                  </TD>
                  <TD>
                    {d.departments.length ? (
                      d.departments.map((x) => x.name).join(", ")
                    ) : (
                      <Box component="span" sx={{ color: "text.muted" }}>
                        –
                      </Box>
                    )}
                  </TD>
                  <TD>
                    <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 0.75 }}>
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
                    </Box>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Box>
      )}
    </>
  );
}
