/** Departments, specializations, the staff register, doctor profiles and account links. */
import type { EmploymentType, StaffType } from "@/api/types";
import { byId, linkedStaff, mustFind, nextNumber } from "../domain";
import { badRequest, conflict, notFound } from "../lib/errors";
import { created, page, route, type Ctx } from "../lib/http";
import { uuid } from "../lib/random";
import { nowIso, today } from "../lib/time";
import { queryBool, querySearch, Validator } from "../lib/validate";
import { db, type DepartmentRow, type SpecializationRow, type StaffRow } from "../store";
import { departmentView, doctorView, staffView } from "../views";
import { revokeUser } from "./auth";
import { auditCtx, requireCanManage, requireHolds } from "./guards";

const STAFF_TYPES: readonly StaffType[] = ["doctor", "nurse", "receptionist", "pharmacist", "accountant", "lab_technician", "administrator", "other"];
const EMPLOYMENT: readonly EmploymentType[] = ["full_time", "part_time", "visiting"];
const STAFF_PHONE = /^\+?[0-9 ()-]{3,30}$/;
const REG_NO = /^[A-Za-z0-9/-]{2,50}$/;
const DEPT_CODE = /^[A-Z][A-Z0-9]{1,9}$/;

const getDepartment = (id: string) => mustFind(db.departments, id, "Department not found");
const getSpecialization = (id: string) => mustFind(db.specializations, id, "Specialization not found");
const getStaff = (id: string) => mustFind(db.staff, id, "Staff member not found");

function activeStaffOrFail(id: string | null | undefined) {
  if (!id) return;
  const s = byId(db.staff, id);
  if (!s || !s.is_active) throw badRequest("The head of department must be an active staff member");
}

function departmentsOrFail(ids: string[], previous: string[] = []) {
  for (const id of ids) {
    const d = byId(db.departments, id);
    if (!d) throw badRequest(`Unknown department: ${id}`);
    if (!d.is_active && !previous.includes(id)) throw badRequest(`${d.name} is deactivated`);
  }
}

function specializationsOrFail(ids: string[], previous: string[] = []) {
  for (const id of ids) {
    const s = byId(db.specializations, id);
    if (!s) throw badRequest(`Unknown specialization: ${id}`);
    if (!s.is_active && !previous.includes(id)) throw badRequest(`${s.name} is deactivated`);
  }
}

function regNoTaken(reg: string, exceptStaffId?: string) {
  return db.staff.some((s) => s.id !== exceptStaffId && s.doctor?.medical_registration_number === reg);
}

export const structureStaffHandlers = [
  /* ------------------------------------------------------- departments */
  route(
    "get",
    "/departments",
    (ctx: Ctx) => {
      const all = queryBool(ctx.query, "include_inactive");
      const q = querySearch(ctx.query)?.toLowerCase();
      return db.departments
        .filter((d) => all || d.is_active)
        .filter((d) => !q || d.name.toLowerCase().includes(q) || d.code.toLowerCase().includes(q))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(departmentView);
    },
    { perms: ["departments:read"] },
  ),

  route(
    "post",
    "/departments",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const name = v.str("name", { required: true, min: 2, max: 100 });
      const code = v.str("code", { required: true, upper: true, pattern: DEPT_CODE });
      const description = v.str("description", { max: 500 });
      const location = v.str("location", { max: 100 });
      const phone = v.str("phone", { pattern: STAFF_PHONE });
      const head = v.uuid("head_staff_id");
      v.done();
      if (db.departments.some((d) => d.name.toLowerCase() === name!.toLowerCase())) throw conflict("A department with this name already exists");
      if (db.departments.some((d) => d.code === code)) throw conflict("A department with this code already exists");
      activeStaffOrFail(head);
      const d: DepartmentRow = {
        id: uuid(),
        name: name!,
        code: code!,
        description: description ?? null,
        location: location ?? null,
        phone: phone ?? null,
        head_staff_id: head ?? null,
        is_active: true,
      };
      db.departments.push(d);
      auditCtx(ctx, { action: "department.created", resource_type: "department", resource_id: d.id, details: { code: d.code } });
      return created(departmentView(d));
    },
    { perms: ["departments:manage"] },
  ),

  route("get", "/departments/:departmentId", (ctx: Ctx) => departmentView(getDepartment(ctx.params.departmentId)), {
    perms: ["departments:read"],
  }),

  route(
    "patch",
    "/departments/:departmentId",
    (ctx: Ctx) => {
      const d = getDepartment(ctx.params.departmentId);
      const v = new Validator(ctx.body);
      const name = v.str("name", { min: 2, max: 100, notNull: true });
      const code = v.str("code", { upper: true, pattern: DEPT_CODE, notNull: true });
      const description = v.str("description", { max: 500 });
      const location = v.str("location", { max: 100 });
      const phone = v.str("phone", { pattern: STAFF_PHONE });
      const head = v.uuid("head_staff_id");
      const active = v.bool("is_active", { notNull: true });
      v.done();
      if (name && db.departments.some((x) => x.id !== d.id && x.name.toLowerCase() === name.toLowerCase())) {
        throw conflict("A department with this name already exists");
      }
      if (code && db.departments.some((x) => x.id !== d.id && x.code === code)) throw conflict("A department with this code already exists");
      if (head) activeStaffOrFail(head);
      if (name) d.name = name;
      if (code) d.code = code;
      if (description !== undefined) d.description = description;
      if (location !== undefined) d.location = location;
      if (phone !== undefined) d.phone = phone;
      if (head !== undefined) d.head_staff_id = head;
      if (typeof active === "boolean") d.is_active = active;
      auditCtx(ctx, { action: "department.updated", resource_type: "department", resource_id: d.id, details: { fields: Object.keys(ctx.body) } });
      return departmentView(d);
    },
    { perms: ["departments:manage"] },
  ),

  /* --------------------------------------------------- specializations */
  route(
    "get",
    "/specializations",
    (ctx: Ctx) => {
      const all = queryBool(ctx.query, "include_inactive");
      const q = querySearch(ctx.query)?.toLowerCase();
      return db.specializations
        .filter((s) => all || s.is_active)
        .filter((s) => !q || s.name.toLowerCase().includes(q))
        .sort((a, b) => a.name.localeCompare(b.name));
    },
    { perms: ["departments:read"] },
  ),

  route(
    "post",
    "/specializations",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const name = v.str("name", { required: true, min: 2, max: 100 });
      const description = v.str("description", { max: 500 });
      v.done();
      if (db.specializations.some((s) => s.name.toLowerCase() === name!.toLowerCase())) throw conflict("A specialization with this name already exists");
      const s: SpecializationRow = { id: uuid(), name: name!, description: description ?? null, is_active: true };
      db.specializations.push(s);
      auditCtx(ctx, { action: "specialization.created", resource_type: "specialization", resource_id: s.id });
      return created(s);
    },
    { perms: ["departments:manage"] },
  ),

  route("get", "/specializations/:specializationId", (ctx: Ctx) => getSpecialization(ctx.params.specializationId), {
    perms: ["departments:read"],
  }),

  route(
    "patch",
    "/specializations/:specializationId",
    (ctx: Ctx) => {
      const s = getSpecialization(ctx.params.specializationId);
      const v = new Validator(ctx.body);
      const name = v.str("name", { min: 2, max: 100, notNull: true });
      const description = v.str("description", { max: 500 });
      const active = v.bool("is_active", { notNull: true });
      v.done();
      if (name && db.specializations.some((x) => x.id !== s.id && x.name.toLowerCase() === name.toLowerCase())) {
        throw conflict("A specialization with this name already exists");
      }
      if (name) s.name = name;
      if (description !== undefined) s.description = description;
      if (typeof active === "boolean") s.is_active = active;
      auditCtx(ctx, { action: "specialization.updated", resource_type: "specialization", resource_id: s.id });
      return s;
    },
    { perms: ["departments:manage"] },
  ),

  /* -------------------------------------------------------------- staff */
  route("get", "/staff/me", (ctx: Ctx) => {
    const s = linkedStaff(ctx.user.id);
    if (!s) throw notFound("No staff record is linked to your account");
    return staffView(s);
  }),

  route(
    "get",
    "/staff",
    (ctx: Ctx) => {
      const all = queryBool(ctx.query, "include_inactive");
      const type = ctx.query.get("staff_type");
      const dept = ctx.query.get("department_id");
      const q = querySearch(ctx.query)?.toLowerCase();
      const rows = db.staff
        .filter((s) => all || s.is_active)
        .filter((s) => !type || s.staff_type === type)
        .filter((s) => !dept || s.department_id === dept || s.doctor?.department_ids.includes(dept))
        .filter((s) => !q || s.full_name.toLowerCase().includes(q) || s.employee_number.toLowerCase().includes(q))
        .sort((a, b) => a.employee_number.localeCompare(b.employee_number));
      return page(ctx, rows, staffView);
    },
    { perms: ["staff:read"] },
  ),

  route(
    "post",
    "/staff",
    (ctx: Ctx) => {
      const v = new Validator(ctx.body);
      const fullName = v.str("full_name", { required: true, min: 2, max: 200 });
      const type = v.oneOf("staff_type", STAFF_TYPES, { required: true });
      const employment = v.oneOf("employment_type", EMPLOYMENT);
      const designation = v.str("designation", { max: 100 });
      const phone = v.str("phone", { pattern: STAFF_PHONE });
      const email = v.email("email");
      const deptId = v.uuid("department_id");
      const joined = v.day("hire_date");
      let doctor: StaffRow["doctor"] = null;
      if (v.has("doctor") && ctx.body.doctor !== null) {
        const dv = v.nested("doctor", ctx.body.doctor);
        const reg = dv.str("medical_registration_number", { required: true, upper: true, pattern: REG_NO });
        const quals = dv.str("qualifications", { max: 500 });
        const bio = dv.str("bio", { max: 2000 });
        const specs = dv.uuids("specialization_ids") ?? [];
        const depts = dv.uuids("department_ids") ?? [];
        if (reg) doctor = { medical_registration_number: reg, qualifications: quals ?? null, bio: bio ?? null, specialization_ids: specs, department_ids: depts };
      }
      if (type === "doctor" && !v.has("doctor")) v.rule("A doctor needs doctor details (at least the medical registration number)");
      if (type && type !== "doctor" && v.has("doctor") && ctx.body.doctor !== null) v.rule("Only doctors have doctor details");
      v.done();
      if (deptId) departmentsOrFail([deptId]);
      if (doctor) {
        if (regNoTaken(doctor.medical_registration_number)) throw conflict("This medical registration number is already registered");
        departmentsOrFail(doctor.department_ids);
        specializationsOrFail(doctor.specialization_ids);
      }
      const s: StaffRow = {
        id: uuid(),
        employee_number: nextNumber("employee"),
        full_name: fullName!,
        staff_type: type!,
        employment_type: employment ?? "full_time",
        designation: designation ?? null,
        phone: phone ?? null,
        email: email ?? null,
        department_id: deptId ?? null,
        hire_date: joined ?? null,
        is_active: true,
        user_id: null,
        created_at: nowIso(),
        updated_at: nowIso(),
        doctor,
      };
      db.staff.push(s);
      auditCtx(ctx, { action: "staff.created", resource_type: "staff", resource_id: s.id, details: { employee_number: s.employee_number } });
      return created(staffView(s));
    },
    { perms: ["staff:manage"] },
  ),

  route("get", "/staff/:staffId", (ctx: Ctx) => staffView(getStaff(ctx.params.staffId)), { perms: ["staff:read"] }),

  route(
    "patch",
    "/staff/:staffId",
    (ctx: Ctx) => {
      const s = getStaff(ctx.params.staffId);
      const v = new Validator(ctx.body);
      const fullName = v.str("full_name", { min: 2, max: 200, notNull: true });
      const type = v.oneOf("staff_type", STAFF_TYPES, { notNull: true });
      const employment = v.oneOf("employment_type", EMPLOYMENT, { notNull: true });
      const designation = v.str("designation", { max: 100 });
      const phone = v.str("phone", { pattern: STAFF_PHONE });
      const email = v.email("email");
      const deptId = v.uuid("department_id");
      const joined = v.day("hire_date");
      const active = v.bool("is_active", { notNull: true });
      v.done();
      if (type && type !== s.staff_type) {
        if (s.staff_type === "doctor") throw badRequest("A doctor's staff type can't be changed");
        if (type === "doctor") throw badRequest("Add doctors as new staff records; nobody becomes a doctor by editing");
      }
      if (deptId && deptId !== s.department_id) departmentsOrFail([deptId]);
      if (active === false && s.is_active) {
        const headed = db.departments.find((d) => d.head_staff_id === s.id);
        if (headed) throw conflict(`This person heads ${headed.name}. Choose another head first.`);
        if (s.staff_type === "doctor") {
          const upcoming = db.appointments.filter(
            (a) => a.doctor_id === s.id && a.queue_date >= today() && ["scheduled", "checked_in", "in_consultation"].includes(a.status),
          ).length;
          if (upcoming) throw conflict(`This doctor has ${upcoming} appointment(s) still to happen. Reschedule or cancel them first.`);
        }
        // Guide 3.12: the linked login goes with the record, under the users' rules.
        const login = s.user_id ? byId(db.users, s.user_id) : undefined;
        if (login?.is_active) {
          if (login.id === ctx.user.id) throw badRequest("You can't change your own active status");
          requireHolds(ctx, ["users:manage"]);
          requireCanManage(ctx, login);
        }
      }
      if (fullName) s.full_name = fullName;
      if (type) s.staff_type = type;
      if (employment) s.employment_type = employment;
      if (designation !== undefined) s.designation = designation;
      if (phone !== undefined) s.phone = phone;
      if (email !== undefined) s.email = email;
      if (deptId !== undefined) s.department_id = deptId;
      if (joined !== undefined) s.hire_date = joined;
      s.updated_at = nowIso();
      if (typeof active === "boolean") {
        const login = s.user_id ? byId(db.users, s.user_id) : undefined;
        if (active === false && s.is_active && login?.is_active) {
          login.is_active = false;
          revokeUser(login.id);
          auditCtx(ctx, { action: "user.deactivated", resource_type: "user", resource_id: login.id });
        }
        s.is_active = active;
      }
      auditCtx(ctx, { action: "staff.updated", resource_type: "staff", resource_id: s.id, details: { fields: Object.keys(ctx.body) } });
      return staffView(s);
    },
    { perms: ["staff:manage"] },
  ),

  route(
    "patch",
    "/staff/:staffId/doctor-profile",
    (ctx: Ctx) => {
      const s = getStaff(ctx.params.staffId);
      if (!s.doctor) throw badRequest("This staff member isn't a doctor");
      const v = new Validator(ctx.body);
      const reg = v.str("medical_registration_number", { upper: true, pattern: REG_NO, notNull: true });
      const quals = v.str("qualifications", { max: 500 });
      const bio = v.str("bio", { max: 2000 });
      v.done();
      if (reg && regNoTaken(reg, s.id)) throw conflict("This medical registration number is already registered");
      if (reg) s.doctor.medical_registration_number = reg;
      if (quals !== undefined) s.doctor.qualifications = quals;
      if (bio !== undefined) s.doctor.bio = bio;
      auditCtx(ctx, { action: "staff.doctor_profile_updated", resource_type: "staff", resource_id: s.id });
      return staffView(s);
    },
    { perms: ["staff:manage"] },
  ),

  route(
    "put",
    "/staff/:staffId/specializations",
    (ctx: Ctx) => {
      const s = getStaff(ctx.params.staffId);
      if (!s.doctor) throw badRequest("This staff member isn't a doctor");
      const v = new Validator(ctx.body);
      const ids = v.uuids("specialization_ids", { required: true });
      v.done();
      specializationsOrFail(ids!, s.doctor.specialization_ids);
      s.doctor.specialization_ids = [...new Set(ids!)];
      auditCtx(ctx, { action: "staff.specializations_changed", resource_type: "staff", resource_id: s.id });
      return staffView(s);
    },
    { perms: ["staff:manage"] },
  ),

  route(
    "put",
    "/staff/:staffId/departments",
    (ctx: Ctx) => {
      const s = getStaff(ctx.params.staffId);
      if (!s.doctor) throw badRequest("This staff member isn't a doctor");
      const v = new Validator(ctx.body);
      const ids = v.uuids("department_ids", { required: true });
      v.done();
      departmentsOrFail(ids!, s.doctor.department_ids);
      s.doctor.department_ids = [...new Set(ids!)];
      auditCtx(ctx, { action: "staff.departments_changed", resource_type: "staff", resource_id: s.id });
      return staffView(s);
    },
    { perms: ["staff:manage"] },
  ),

  route(
    "put",
    "/staff/:staffId/account",
    (ctx: Ctx) => {
      const s = getStaff(ctx.params.staffId);
      const v = new Validator(ctx.body);
      if (!v.has("user_id")) v.push("missing", ["user_id"], "Field required", ctx.body);
      const userId = v.uuid("user_id");
      v.done();
      if (userId === ctx.user.id || (s.user_id === ctx.user.id && userId !== s.user_id)) {
        throw badRequest("You can't link or unlink your own account");
      }
      const next = userId ? byId(db.users, userId) : null;
      if (userId && !next) throw badRequest("Unknown user");
      const prev = byId(db.users, s.user_id);
      if (next) requireCanManage(ctx, next);
      if (prev) requireCanManage(ctx, prev);
      if (s.staff_type === "doctor") ctx.require("schedules:read", "appointments:read", "appointments:manage");
      if (next) {
        const other = db.staff.find((x) => x.user_id === next.id && x.id !== s.id);
        if (other) throw conflict(`That account is already linked to ${other.employee_number} (${other.full_name})`);
      }
      if (s.staff_type === "doctor" && db.appointments.some((a) => a.doctor_id === s.id && a.status === "in_consultation")) {
        throw conflict("This doctor has a patient in consultation. Complete it before changing the account link.");
      }
      s.user_id = next ? next.id : null;
      auditCtx(ctx, { action: next ? "staff.account_linked" : "staff.account_unlinked", resource_type: "staff", resource_id: s.id, details: { user_id: s.user_id } });
      return staffView(s);
    },
    { perms: ["staff:manage"] },
  ),

  /* ------------------------------------------------------------ doctors */
  route(
    "get",
    "/doctors",
    (ctx: Ctx) => {
      const spec = ctx.query.get("specialization_id");
      const dept = ctx.query.get("department_id");
      const q = querySearch(ctx.query)?.toLowerCase();
      return db.staff
        .filter((s) => s.staff_type === "doctor" && s.doctor && s.is_active)
        .filter((s) => !spec || s.doctor!.specialization_ids.includes(spec))
        .filter((s) => !dept || s.doctor!.department_ids.includes(dept))
        .filter((s) => !q || s.full_name.toLowerCase().includes(q) || s.doctor!.medical_registration_number.toLowerCase().includes(q))
        .sort((a, b) => a.full_name.localeCompare(b.full_name))
        .map(doctorView);
    },
    { perms: ["staff:read"] },
  ),

  route(
    "get",
    "/doctors/:doctorId",
    (ctx: Ctx) => {
      const s = byId(db.staff, ctx.params.doctorId);
      if (!s || s.staff_type !== "doctor") throw notFound("Doctor not found");
      return doctorView(s);
    },
    { perms: ["staff:read"] },
  ),
];
