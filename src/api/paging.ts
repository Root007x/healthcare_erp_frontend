import { api, type Query } from "./client";
import type { Page } from "./types";

const MAX_LIMIT = 200;

/**
 * Some screens need every row of a paged list (GET /users has no search or filter,
 * guide 11.4). Pages through at the maximum page size until `total` is reached.
 */
export async function fetchAllPages<T>(path: string, query: Query = {}, signal?: AbortSignal): Promise<T[]> {
  const items: T[] = [];
  let offset = 0;
  for (;;) {
    const page = await api.get<Page<T>>(path, { ...query, offset, limit: MAX_LIMIT }, signal);
    items.push(...page.items);
    offset += MAX_LIMIT;
    if (page.items.length === 0 || offset >= page.total) break;
  }
  return items;
}
