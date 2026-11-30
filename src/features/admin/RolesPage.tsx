"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRoles } from "@/api/lookups";
import { Can } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  ButtonLink,
  EmptyState,
  ErrorNotice,
  LoadingBlock,
  PageHeader,
  StatusMark,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { sortRoles } from "./api";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";

export function RolesPage() {
  return (
    <Guard all={["roles:read"]}>
      <Roles />
    </Guard>
  );
}

function Roles() {
  const router = useRouter();
  const { data: roles, error, refetch } = useRoles();

  return (
    <>
      <PageHeader
        title="Roles"
        description="A role is a named set of permissions. Accounts get their permissions from their roles. You can only grant permissions you hold yourself."
        actions={
          <Can perm="roles:manage">
            <ButtonLink href="/admin/roles/new" variant="primary" icon={<AddRounded sx={{ fontSize: 16 }} />}>
              New role
            </ButtonLink>
          </Can>
        }
      />
      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : !roles ? (
        <LoadingBlock label="Loading roles" />
      ) : roles.length === 0 ? (
        <EmptyState title="No roles yet" />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>Name</TH>
              <TH>Description</TH>
              <TH align="right">Permissions</TH>
              <TH>Changes</TH>
            </tr>
          </THead>
          <TBody>
            {sortRoles(roles).map((r) => (
              <TR key={r.id} onClick={() => router.push(`/admin/roles/${r.id}`)}>
                <TD sx={{ fontWeight: 500 }}>
                  <Box
                    component={Link}
                    href={`/admin/roles/${r.id}`}
                    sx={{ "&:hover": { textDecoration: "underline" } }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {r.name}
                  </Box>
                </TD>
                <TD sx={{ color: "text.secondary" }}>
                  {r.description || (
                    <Box component="span" sx={{ color: "text.muted" }}>
                      No description
                    </Box>
                  )}
                </TD>
                <TD align="right">{r.permissions.length}</TD>
                <TD>
                  {r.is_system ? (
                    <StatusMark tone="neutral">System role, can&apos;t be changed</StatusMark>
                  ) : (
                    <Box component="span" sx={{ color: "text.muted" }}>
                      Editable
                    </Box>
                  )}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
