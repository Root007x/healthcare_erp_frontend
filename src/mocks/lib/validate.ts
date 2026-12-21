/**
 * A small body validator that reports problems in FastAPI's 422 format (guide 6.4):
 * {"detail": [{"type", "loc", "msg", "input", "ctx"}]}.
 *
 * Each reader returns `undefined` when the field is absent (PATCH: keep), `null` when it
 * was sent as null (PATCH: clear), or the cleaned value. Errors are collected and thrown
 * together by `done()`.
 */
import { isMoneyInput } from "./money";
import { isDay } from "./time";

export type Loc = (string | number)[];

export interface FieldError {
  type: string;
  loc: Loc;
  msg: string;
  input?: unknown;
  ctx?: Record<string, unknown>;
}

export class ValidationFailed extends Error {
  constructor(readonly errors: FieldError[]) {
    super("Validation failed");
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Common {
  required?: boolean;
  /** Refuse null (fields that can't be empty). */
  notNull?: boolean;
}

export class Validator {
  readonly errors: FieldError[];

  constructor(
    private readonly body: Record<string, unknown>,
    private readonly prefix: Loc = ["body"],
    errors?: FieldError[],
  ) {
    this.errors = errors ?? [];
  }

  /** A validator for a nested object (list item), sharing this one's error list. */
  nested(field: string | number, value: unknown): Validator {
    const obj = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      this.push("dict_type", [field], "Input should be a valid dictionary or object to extract fields from", value);
    }
    return new Validator(obj, [...this.prefix, field], this.errors);
  }

  push(type: string, loc: Loc, msg: string, input?: unknown, ctx?: Record<string, unknown>) {
    const e: FieldError = { type, loc: [...this.prefix, ...loc], msg, input };
    if (ctx) e.ctx = ctx;
    this.errors.push(e);
  }

  /** A rule spanning several fields: loc ["body"], msg "Value error, ...". */
  rule(message: string) {
    this.errors.push({
      type: "value_error",
      loc: [...this.prefix],
      msg: `Value error, ${message}`,
      input: this.body,
      ctx: { error: {} },
    });
  }

  has(field: string) {
    return Object.prototype.hasOwnProperty.call(this.body, field);
  }

  private present(field: string, opts: Common): "absent" | "null" | "value" {
    if (!this.has(field) || this.body[field] === undefined) {
      if (opts.required) this.push("missing", [field], "Field required", this.body);
      return "absent";
    }
    if (this.body[field] === null) {
      if (opts.required || opts.notNull) this.push("missing", [field], "Field required", null);
      return "null";
    }
    return "value";
  }

  str(
    field: string,
    opts: Common & { min?: number; max?: number; pattern?: RegExp; trim?: boolean; upper?: boolean; lower?: boolean } = {},
  ): string | null | undefined {
    const state = this.present(field, opts);
    if (state === "absent") return undefined;
    if (state === "null") return null;
    const raw = this.body[field];
    if (typeof raw !== "string") {
      this.push("string_type", [field], "Input should be a valid string", raw);
      return undefined;
    }
    let v = opts.trim === false ? raw : raw.trim();
    if (opts.upper) v = v.toUpperCase();
    if (opts.lower) v = v.toLowerCase();
    if (opts.min !== undefined && v.length < opts.min) {
      this.push(
        "string_too_short",
        [field],
        `String should have at least ${opts.min} character${opts.min === 1 ? "" : "s"}`,
        raw,
        { min_length: opts.min },
      );
      return undefined;
    }
    if (opts.max !== undefined && v.length > opts.max) {
      this.push("string_too_long", [field], `String should have at most ${opts.max} characters`, raw, {
        max_length: opts.max,
      });
      return undefined;
    }
    if (opts.pattern && !opts.pattern.test(v)) {
      this.push("string_pattern_mismatch", [field], `String should match pattern '${opts.pattern.source}'`, raw, {
        pattern: opts.pattern.source,
      });
      return undefined;
    }
    return v;
  }

  email(field: string, opts: Common = {}): string | null | undefined {
    const v = this.str(field, { ...opts, max: 254 });
    if (typeof v !== "string") return v;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
      this.push("value_error", [field], "value is not a valid email address: An email address must have an @-sign.", v);
      return undefined;
    }
    return v.toLowerCase();
  }

  /** Phone: separators removed, then ^\+?[0-9]{5,15}$ (guide 8). */
  phone(field: string, opts: Common = {}): string | null | undefined {
    const v = this.str(field, opts);
    if (typeof v !== "string") return v;
    const cleaned = v.replace(/[\s\-.()]/g, "");
    if (!/^\+?[0-9]{5,15}$/.test(cleaned)) {
      this.push("value_error", [field], "Value error, Enter a phone number of 5 to 15 digits", v);
      return undefined;
    }
    return cleaned;
  }

  int(field: string, opts: Common & { min?: number; max?: number } = {}): number | null | undefined {
    const state = this.present(field, opts);
    if (state === "absent") return undefined;
    if (state === "null") return null;
    const raw = this.body[field];
    const n = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
    if (typeof n !== "number" || !Number.isInteger(n)) {
      this.push("int_parsing", [field], "Input should be a valid integer", raw);
      return undefined;
    }
    if (opts.min !== undefined && n < opts.min) {
      this.push("greater_than_equal", [field], `Input should be greater than or equal to ${opts.min}`, raw, { ge: opts.min });
      return undefined;
    }
    if (opts.max !== undefined && n > opts.max) {
      this.push("less_than_equal", [field], `Input should be less than or equal to ${opts.max}`, raw, { le: opts.max });
      return undefined;
    }
    return n;
  }

  /** A decimal reading (not money): a number or a numeric string, range and decimal places checked. */
  decimal(field: string, opts: Common & { min?: number; max?: number; places?: number } = {}): number | null | undefined {
    const state = this.present(field, opts);
    if (state === "absent") return undefined;
    if (state === "null") return null;
    const raw = this.body[field];
    const n = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
    if (typeof n !== "number" || !Number.isFinite(n)) {
      this.push("decimal_parsing", [field], "Input should be a valid decimal", raw);
      return undefined;
    }
    if (opts.min !== undefined && n < opts.min) {
      this.push("greater_than_equal", [field], `Input should be greater than or equal to ${opts.min}`, raw, { ge: opts.min });
      return undefined;
    }
    if (opts.max !== undefined && n > opts.max) {
      this.push("less_than_equal", [field], `Input should be less than or equal to ${opts.max}`, raw, { le: opts.max });
      return undefined;
    }
    if (opts.places !== undefined && Math.abs(Math.round(n * 10 ** opts.places) - n * 10 ** opts.places) > 1e-6) {
      const pl = opts.places;
      this.push("decimal_max_places", [field], `Decimal input should have no more than ${pl} decimal place${pl === 1 ? "" : "s"}`, raw, { decimal_places: pl });
      return undefined;
    }
    return n;
  }

  bool(field: string, opts: Common = {}): boolean | null | undefined {
    const state = this.present(field, opts);
    if (state === "absent") return undefined;
    if (state === "null") return null;
    const raw = this.body[field];
    if (typeof raw !== "boolean") {
      this.push("bool_type", [field], "Input should be a valid boolean", raw);
      return undefined;
    }
    return raw;
  }

  oneOf<T extends string>(field: string, values: readonly T[], opts: Common = {}): T | null | undefined {
    const state = this.present(field, opts);
    if (state === "absent") return undefined;
    if (state === "null") return null;
    const raw = this.body[field];
    if (typeof raw !== "string" || !values.includes(raw as T)) {
      const expected = values.map((v) => `'${v}'`).join(", ").replace(/, ([^,]*)$/, " or $1");
      this.push("enum", [field], `Input should be ${expected}`, raw, { expected });
      return undefined;
    }
    return raw as T;
  }

  day(field: string, opts: Common = {}): string | null | undefined {
    const state = this.present(field, opts);
    if (state === "absent") return undefined;
    if (state === "null") return null;
    const raw = this.body[field];
    if (!isDay(raw)) {
      this.push("date_from_datetime_parsing", [field], "Input should be a valid date in the format YYYY-MM-DD", raw);
      return undefined;
    }
    return raw;
  }

  instant(field: string, opts: Common = {}): string | null | undefined {
    const state = this.present(field, opts);
    if (state === "absent") return undefined;
    if (state === "null") return null;
    const raw = this.body[field];
    if (typeof raw !== "string" || Number.isNaN(Date.parse(raw))) {
      this.push("datetime_from_date_parsing", [field], "Input should be a valid datetime", raw);
      return undefined;
    }
    if (!/(Z|[+-]\d{2}:?\d{2})$/.test(raw)) {
      this.push("timezone_aware", [field], "Input should have timezone info", raw);
      return undefined;
    }
    return raw;
  }

  uuid(field: string, opts: Common = {}): string | null | undefined {
    const state = this.present(field, opts);
    if (state === "absent") return undefined;
    if (state === "null") return null;
    const raw = this.body[field];
    if (typeof raw !== "string" || !UUID_RE.test(raw)) {
      this.push("uuid_parsing", [field], "Input should be a valid UUID", raw);
      return undefined;
    }
    return raw.toLowerCase();
  }

  uuids(field: string, opts: Common = {}): string[] | undefined {
    const state = this.present(field, opts);
    if (state !== "value") return state === "null" ? undefined : undefined;
    const raw = this.body[field];
    if (!Array.isArray(raw)) {
      this.push("list_type", [field], "Input should be a valid list", raw);
      return undefined;
    }
    const out: string[] = [];
    raw.forEach((v, i) => {
      if (typeof v !== "string" || !UUID_RE.test(v)) this.push("uuid_parsing", [field, i], "Input should be a valid UUID", v);
      else out.push(v.toLowerCase());
    });
    return out;
  }

  list(field: string, opts: Common & { min?: number; max?: number } = {}): unknown[] | undefined {
    const state = this.present(field, opts);
    if (state !== "value") return undefined;
    const raw = this.body[field];
    if (!Array.isArray(raw)) {
      this.push("list_type", [field], "Input should be a valid list", raw);
      return undefined;
    }
    if (opts.min !== undefined && raw.length < opts.min) {
      this.push("too_short", [field], `List should have at least ${opts.min} item${opts.min === 1 ? "" : "s"} after validation, not ${raw.length}`, raw, {
        field_type: "List",
        min_length: opts.min,
        actual_length: raw.length,
      });
      return undefined;
    }
    if (opts.max !== undefined && raw.length > opts.max) {
      this.push("too_long", [field], `List should have at most ${opts.max} items after validation, not ${raw.length}`, raw, {
        field_type: "List",
        max_length: opts.max,
        actual_length: raw.length,
      });
      return undefined;
    }
    return raw;
  }

  /** Money as a decimal string; `positive` means > 0. */
  money(field: string, opts: Common & { positive?: boolean } = {}): string | null | undefined {
    const state = this.present(field, opts);
    if (state === "absent") return undefined;
    if (state === "null") return null;
    const raw = this.body[field];
    if (!isMoneyInput(raw)) {
      this.push("decimal_parsing", [field], "Input should be a valid decimal with at most 2 decimal places and 12 digits", raw);
      return undefined;
    }
    const v = String(raw).trim();
    if (opts.positive && Number(v) <= 0) {
      this.push("greater_than", [field], "Input should be greater than 0", raw, { gt: "0" });
      return undefined;
    }
    return v;
  }

  done() {
    if (this.errors.length) throw new ValidationFailed(this.errors);
  }
}

/** Query parameter checks, reported with loc ["query", name]. */
export function queryInt(
  q: URLSearchParams,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = q.get(name);
  if (raw === null || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n)) {
    throw new ValidationFailed([{ type: "int_parsing", loc: ["query", name], msg: "Input should be a valid integer", input: raw }]);
  }
  if (n < min) {
    throw new ValidationFailed([
      { type: "greater_than_equal", loc: ["query", name], msg: `Input should be greater than or equal to ${min}`, input: raw, ctx: { ge: min } },
    ]);
  }
  if (n > max) {
    throw new ValidationFailed([
      { type: "less_than_equal", loc: ["query", name], msg: `Input should be less than or equal to ${max}`, input: raw, ctx: { le: max } },
    ]);
  }
  return n;
}

export function queryDay(q: URLSearchParams, name: string): string | undefined {
  const raw = q.get(name);
  if (raw === null || raw === "") return undefined;
  if (!isDay(raw) || raw < "1900-01-01" || raw > "2999-12-31") {
    throw new ValidationFailed([
      { type: "date_from_datetime_parsing", loc: ["query", name], msg: "Input should be a valid date in the format YYYY-MM-DD", input: raw },
    ]);
  }
  return raw;
}

export function queryBool(q: URLSearchParams, name: string): boolean {
  const raw = q.get(name);
  return raw === "true" || raw === "1";
}

export function querySearch(q: URLSearchParams, name = "search"): string | undefined {
  const raw = q.get(name);
  if (raw === null) return undefined;
  const v = raw.trim();
  if (!v) return undefined;
  if (v.length > 100) {
    throw new ValidationFailed([
      { type: "string_too_long", loc: ["query", name], msg: "String should have at most 100 characters", input: raw, ctx: { max_length: 100 } },
    ]);
  }
  return v;
}
