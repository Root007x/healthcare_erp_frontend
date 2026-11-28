/**
 * Only same-origin paths: never let `?next=` (or `?then=`) send someone to another
 * site. Returns the path, or null when it isn't a safe in-app path.
 */
export function safeNext(next: string | null | undefined): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null;
  return next;
}
