import { isApiError } from "@/api/client";

/** Polls every `ms`, three times slower while the server answers 503 (guide 9.1). */
export const pollEvery = (ms: number) => (query: { state: { error: Error | null } }) => {
  const e = query.state.error;
  return isApiError(e) && e.status === 503 ? ms * 3 : ms;
};
