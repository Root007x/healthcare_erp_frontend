"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useDepartments } from "@/api/lookups";
import type { StaffType } from "@/api/types";
import { Can, useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  ButtonLink,
  Checkbox,
  EmptyState,
  ErrorNotice,
  Ident,
  LoadingBlock,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  ActiveStatusMark,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Toolbar,
} from "@/components/ui";
import { useDebounced, useOffset, useSearchParamState } from "@/lib/hooks";
import { options, staffTypeLabel } from "@/lib/labels";
import Box from "@mui/material/Box";
import { useStaffList } from "./api";
import PersonAddRounded from "@mui/icons-material/PersonAddRounded";

const LIMIT = 50;

export function StaffPage() {
  return (
    <Guard all={["staff:read"]}>
      <StaffRegister />
    </Guard>
  );
}

function StaffRegister() {
  const router = useRouter();
  const { can } = useAuth();
  const [q, setQ] = useSearchParamState("q");
  const [type, setType] = useSearchParamState("type");
  const [dept, setDept] = useSearchParamState("department");
  const [inactive, setInactive] = useSearchParamState("inactive");
  const [offset, setOffset] = useOffset();
  const [draft, setDraft] = useState(q);
  const search = useDebounced(draft.trim(), 300);
  const departments = useDepartments(true);

  useEffect(() => {
    if (search !== q) setQ(search, { offset: null });
  }, [search, q, setQ]);

  const { data, error, isPending, isFetching, refetch } = useStaffList({
    search: q,
    staff_type: (type as StaffType) || "",
    department_id: dept,
    include_inactive: inactive === "1",
    offset,
    limit: LIMIT,
  });

  return (
    <>
      <PageHeader
        title="Staff register"
        description="Everyone who works here, with or without a sign-in account. Doctors are staff records with a doctor profile, linked to their account."
        actions={
          <Can perm="staff:manage">
            <ButtonLink href="/admin/staff/new" variant="primary" icon={<PersonAddRounded sx={{ fontSize: 16 }} />}>
              Add staff member
            </ButtonLink>
          </Can>
        }
      />

      <Toolbar>
        <SearchInput
          label="Search staff"
          value={draft}
          onChange={setDraft}
          placeholder="Name or employee number"
          sx={{ width: "100%", maxWidth: "384px" }}
        />
        <Box sx={{ width: "192px" }}>
          <Box
            component="label"
            htmlFor="staff-type"
            sx={{ mb: 0.75, display: "block", fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500 }}
          >
            Type
          </Box>
          <Select id="staff-type" value={type} onChange={(e) => setType(e.target.value, { offset: null })}>
            <option value="">Any type</option>
            {options(staffTypeLabel).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Box>
        {can("departments:read") && (
          <Box sx={{ width: "224px" }}>
            <Box
              component="label"
              htmlFor="staff-dept"
              sx={{ mb: 0.75, display: "block", fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500 }}
            >
              Department
            </Box>
            <Select id="staff-dept" value={dept} onChange={(e) => setDept(e.target.value, { offset: null })}>
              <option value="">Any department</option>
              {departments.data?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                  {d.is_active ? "" : " (deactivated)"}
                </option>
              ))}
            </Select>
          </Box>
        )}
        <Checkbox
          sx={{ pb: 1.25 }}
          label="Include deactivated"
          checked={inactive === "1"}
          onChange={(e) => setInactive(e.target.checked ? "1" : null, { offset: null })}
        />
      </Toolbar>

      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Loading the register" />
      ) : data.items.length === 0 ? (
        <EmptyState title={q || type || dept ? "Nobody matches these filters" : "No staff recorded yet"}>
          {q || type || dept ? "Clear the search or choose another type or department." : undefined}
        </EmptyState>
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          <Table>
            <THead>
              <tr>
                <TH>Employee number</TH>
                <TH>Name</TH>
                <TH>Type</TH>
                <TH>Designation</TH>
                <TH>Department</TH>
                <TH>Account</TH>
                <TH>Status</TH>
              </tr>
            </THead>
            <TBody>
              {data.items.map((s) => (
                <TR key={s.id} muted={!s.is_active} onClick={() => router.push(`/admin/staff/${s.id}`)}>
                  <TD>
                    <Ident>{s.employee_number}</Ident>
                  </TD>
                  <TD sx={{ fontWeight: 500 }}>
                    <Box
                      component={Link}
                      href={`/admin/staff/${s.id}`}
                      sx={{ "&:hover": { textDecoration: "underline" } }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {s.full_name}
                    </Box>
                  </TD>
                  <TD>{staffTypeLabel[s.staff_type]}</TD>
                  <TD>
                    {s.designation ?? (
                      <Box component="span" sx={{ color: "text.muted" }}>
                        –
                      </Box>
                    )}
                  </TD>
                  <TD>
                    {s.department?.name ?? (
                      <Box component="span" sx={{ color: "text.muted" }}>
                        –
                      </Box>
                    )}
                  </TD>
                  <TD>
                    {s.user_id ? (
                      "Linked"
                    ) : (
                      <Box component="span" sx={{ color: "text.muted" }}>
                        None
                      </Box>
                    )}
                  </TD>
                  <TD>
                    <ActiveStatusMark active={s.is_active} />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="staff" />
        </Box>
      )}
    </>
  );
}
