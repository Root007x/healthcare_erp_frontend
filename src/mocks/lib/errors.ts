/** An API error the mock throws from anywhere; the router turns it into a response. */
export class ApiFail extends Error {
  constructor(
    readonly status: number,
    readonly body: Record<string, unknown>,
  ) {
    super(typeof body.detail === "string" ? body.detail : `HTTP ${status}`);
  }
}

/** `{"detail": "..."}` plus optional extra fields (matches, current_version, appointments). */
export function fail(status: number, detail: string, extra?: Record<string, unknown>): ApiFail {
  return new ApiFail(status, { detail, ...extra });
}

export const badRequest = (detail: string) => fail(400, detail);
export const forbidden = (detail: string) => fail(403, detail);
export const notFound = (detail: string) => fail(404, detail);
export const conflict = (detail: string, extra?: Record<string, unknown>) => fail(409, detail, extra);
export const unauthorized = (detail = "Could not validate credentials") => fail(401, detail);
