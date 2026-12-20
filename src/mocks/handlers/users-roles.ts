/** Accounts, invitations, roles and the permission catalogue (guide 3.12, 5.3). */
import { audit, byId, mustFind } from "../domain";
import { badRequest, conflict, forbidden } from "../lib/errors";
import { accepted, created, noContent, page, route, type Ctx } from "../lib/http";
import { uuid } from "../lib/random";
import { nowIso } from "../lib/time";
import { Validator } from "../lib/validate";
import { db, type RoleRow, type UserRow } from "../store";
import { meView, roleView, userView } from "../views";
import { demoLink, revokeUser } from "./auth";
import { auditCtx, requireCanManage, requireHolds } from "./guards";

const getUser = (id: string) => mustFind(db.users, id, "User not found");
const getRole = (id: string) => mustFind(db.roles, id, "Role not found");
const ROLE_NAME = /^[a-z][a-z0-9_]{1,49}$/;

function rolesOrFail(ids: string[]): RoleRow[] {
  return ids.map((id) => {
    const r = byId(db.roles, id);
    if (!r) throw badRequest(`Unknown role: ${id}`);
    return r;
  });
}

function permissionsOrFail(codes: unknown, v: Validator): string[] | undefined {
  if (codes === undefined) return undefined;
  if (!Array.isArray(codes) || codes.some((c) => typeof c !== "string")) {
    v.push("list_type", ["permissions"], "Input should be a valid list", codes);
    return undefined;
  }
  const known = new Set(db.permissions.map((p) => p.code));
  for (const c of codes as string[]) if (!known.has(c)) throw badRequest(`Unknown permission: ${c}`);
  return [...new Set(codes as string[])].sort();
}

function rolePermissions(role: RoleRow): string[] {
  return role.is_system ? db.permissions.map((p) => p.code) : role.permissions;
}

export const userRoleHandlers = [
  /* ------------------------------------------------------------ me */
  route("get", "/users/me", (ctx: Ctx) => meView(ctx.user)),

  route("patch", "/users/me", (ctx: Ctx) => {
    const v = new Validator(ctx.body);
    const name = v.str("full_name", { min: 1, max: 255 });
    v.done();
    if (name !== undefined) ctx.user.full_name = name;
    return meView(ctx.user);
  }),

  route("post", "/users/me/password", (ctx: Ctx) => {
    const v = new Validator(ctx.body);
    const current = v.str("current_password", { required: true, min: 1, max: 128, trim: false });
    const next = v.str("new_password", { required: true, min: 8, max: 128, trim: false });
    v.done();
    if (current !== ctx.user.password) throw badRequest("Current password is incorrect");
    ctx.user.password = next!;
    revokeUser(ctx.user.id);
    auditCtx(ctx, { action: "user.password_changed", resource_type: "user", resource_id: ctx.user.id });
    return noContent();
  }),

  /* --------------------------------------------------------- users */
  route(
    "get",
    "/users",
    (ctx: Ctx) => page(ctx, [...db.users].sort((a, b) => a.created_at.localeCompare(b.created_at)), userView),
    { perms: ["users:read"] },
  ),

  route(
    "post",
    "/users",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const email = v.email("email", { required: true });
      const fullName = v.str("full_name", { min: 1, max: 255 });
      const roleIds = v.uuids("role_ids") ?? [];
      v.done();
      if (/@(mailinator|example\.invalid)\b/.test(email!)) throw badRequest("This email domain can't receive mail");
      const roles = rolesOrFail(roleIds);
      requireHolds(ctx, roles.flatMap(rolePermissions));
      if (db.users.some((u) => u.email === email)) throw conflict("Email already registered");
      const user: UserRow = {
        id: uuid(),
        email: email!,
        full_name: fullName ?? null,
        password: "",
        role_ids: roles.map((r) => r.id),
        is_active: true,
        email_verified: false,
        two_factor_enabled: false,
        created_at: nowIso(),
      };
      db.users.push(user);
      demoLink(user, "accept-invite");
      auditCtx(ctx, { action: "user.invited", resource_type: "user", resource_id: user.id, details: { roles: roles.map((r) => r.name) } });
      return created(userView(user));
    },
    { perms: ["users:manage"] },
  ),

  route("get", "/users/:userId", (ctx: Ctx) => userView(getUser(ctx.params.userId)), { perms: ["users:read"] }),

  route(
    "patch",
    "/users/:userId",
    (ctx: Ctx) => {
      const target = getUser(ctx.params.userId);
      const v = new Validator(ctx.body);
      const name = v.str("full_name", { min: 1, max: 255 });
      const active = v.bool("is_active", { notNull: true });
      v.done();
      if (active !== undefined && target.id === ctx.user.id) throw badRequest("You can't change your own active status");
      requireCanManage(ctx, target);
      if (name !== undefined) target.full_name = name;
      if (active !== undefined && active !== null && active !== target.is_active) {
        target.is_active = active;
        if (!active) revokeUser(target.id);
        auditCtx(ctx, { action: active ? "user.reactivated" : "user.deactivated", resource_type: "user", resource_id: target.id });
      } else {
        auditCtx(ctx, { action: "user.updated", resource_type: "user", resource_id: target.id, details: { fields: Object.keys(ctx.body) } });
      }
      return userView(target);
    },
    { perms: ["users:manage"] },
  ),

  route(
    "put",
    "/users/:userId/roles",
    (ctx: Ctx) => {
      const target = getUser(ctx.params.userId);
      const v = new Validator(ctx.body);
      const ids = v.uuids("role_ids", { required: true });
      v.done();
      if (target.id === ctx.user.id) throw badRequest("You can't change your own roles");
      requireCanManage(ctx, target);
      const roles = rolesOrFail(ids!);
      const before = new Set(target.role_ids);
      const after = new Set(roles.map((r) => r.id));
      const changed = db.roles.filter((r) => before.has(r.id) !== after.has(r.id));
      requireHolds(ctx, changed.flatMap(rolePermissions));
      target.role_ids = [...after];
      auditCtx(ctx, { action: "user.roles_changed", resource_type: "user", resource_id: target.id, details: { roles: roles.map((r) => r.name) } });
      return userView(target);
    },
    { perms: ["users:manage"] },
  ),

  route(
    "post",
    "/users/:userId/invitation",
    (ctx: Ctx) => {
      const target = getUser(ctx.params.userId);
      requireCanManage(ctx, target);
      if (!target.is_active) throw badRequest("This account is deactivated");
      if (target.email_verified) throw badRequest("This account is already set up");
      demoLink(target, "accept-invite");
      auditCtx(ctx, { action: "user.invitation_resent", resource_type: "user", resource_id: target.id });
      return accepted("A new invitation is on its way. The earlier link no longer works.");
    },
    { perms: ["users:manage"] },
  ),

  route(
    "post",
    "/users/:userId/sessions/revoke",
    (ctx: Ctx) => {
      const target = getUser(ctx.params.userId);
      requireCanManage(ctx, target);
      revokeUser(target.id);
      auditCtx(ctx, { action: "user.sessions_revoked", resource_type: "user", resource_id: target.id });
      return noContent();
    },
    { perms: ["users:manage"] },
  ),

  /* --------------------------------------------- permissions, roles */
  route("get", "/permissions", () => db.permissions, { perms: ["roles:read"] }),

  route(
    "get",
    "/roles",
    () => [...db.roles].sort((a, b) => Number(b.is_system) - Number(a.is_system) || a.name.localeCompare(b.name)).map((r) => roleView({ ...r, permissions: rolePermissions(r) })),
    { perms: ["roles:read"] },
  ),

  route(
    "get",
    "/roles/:roleId",
    (ctx: Ctx) => {
      const r = getRole(ctx.params.roleId);
      return roleView({ ...r, permissions: rolePermissions(r) });
    },
    { perms: ["roles:read"] },
  ),

  route(
    "post",
    "/roles",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const name = v.str("name", { required: true, pattern: ROLE_NAME });
      const description = v.str("description", { max: 255 });
      const perms = permissionsOrFail(ctx.body.permissions ?? [], v);
      v.done();
      requireHolds(ctx, perms ?? []);
      if (db.roles.some((r) => r.name === name)) throw conflict("A role with this name already exists");
      const role: RoleRow = { id: uuid(), name: name!, description: description ?? null, permissions: perms ?? [], is_system: false };
      db.roles.push(role);
      auditCtx(ctx, { action: "role.created", resource_type: "role", resource_id: role.id, details: { name: role.name } });
      return created(roleView(role));
    },
    { perms: ["roles:manage"] },
  ),

  route(
    "patch",
    "/roles/:roleId",
    (ctx: Ctx) => {
      const role = getRole(ctx.params.roleId);
      if (role.is_system) throw forbidden("System roles can't be changed");
      const v = new Validator(ctx.body);
      const name = v.str("name", { pattern: ROLE_NAME, notNull: true });
      const description = v.str("description", { max: 255 });
      v.done();
      requireHolds(ctx, role.permissions);
      if (name && db.roles.some((r) => r.id !== role.id && r.name === name)) throw conflict("A role with this name already exists");
      if (name) role.name = name;
      if (description !== undefined) role.description = description;
      auditCtx(ctx, { action: "role.updated", resource_type: "role", resource_id: role.id });
      return roleView(role);
    },
    { perms: ["roles:manage"] },
  ),

  route(
    "put",
    "/roles/:roleId/permissions",
    (ctx: Ctx) => {
      const role = getRole(ctx.params.roleId);
      if (role.is_system) throw forbidden("System roles can't be changed");
      const v = new Validator(ctx.body);
      if (!v.has("permissions")) v.push("missing", ["permissions"], "Field required", ctx.body);
      const perms = permissionsOrFail(ctx.body.permissions, v);
      v.done();
      requireHolds(ctx, [...role.permissions, ...(perms ?? [])]);
      role.permissions = perms ?? [];
      auditCtx(ctx, { action: "role.permissions_changed", resource_type: "role", resource_id: role.id, details: { permissions: role.permissions } });
      return roleView(role);
    },
    { perms: ["roles:manage"] },
  ),

  route(
    "delete",
    "/roles/:roleId",
    (ctx: Ctx) => {
      const role = getRole(ctx.params.roleId);
      if (role.is_system) throw forbidden("System roles can't be changed");
      requireHolds(ctx, role.permissions);
      const holders = db.users.filter((u) => u.role_ids.includes(role.id)).length;
      if (holders) throw conflict(`This role is assigned to ${holders} account(s). Remove it from them first.`);
      db.roles.splice(db.roles.indexOf(role), 1);
      audit({ actor: ctx.actor, action: "role.deleted", resource_type: "role", resource_id: role.id, details: { name: role.name }, request_id: ctx.requestId });
      return noContent();
    },
    { perms: ["roles:manage"] },
  ),
];
