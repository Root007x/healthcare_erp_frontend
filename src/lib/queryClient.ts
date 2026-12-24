import { QueryClient } from "@tanstack/react-query";
import { isApiError, SignedOutError } from "@/api/client";

/**
 * Reads retry only on 503/network trouble with backoff; 4xx never retries.
 * Writes never retry here: the client handles the one safe 409 (guide 6.6, 9.3).
 */
export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        refetchOnWindowFocus: false,
        retry: (count, error) => {
          if (error instanceof SignedOutError) return false;
          if (isApiError(error)) {
            if (error.networkError || error.status === 503) return count < 3;
            return false;
          }
          return count < 1;
        },
        retryDelay: (attempt, error) => {
          if (isApiError(error) && error.retryAfter) return error.retryAfter * 1000;
          return Math.min(1000 * 2 ** attempt, 15_000);
        },
      },
      mutations: { retry: false },
    },
  });
}
