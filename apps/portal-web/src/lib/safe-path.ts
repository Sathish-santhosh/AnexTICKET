/**
 * Returns `path` only when it is a same-origin app path ("/x", not "//host" or "/\host").
 * Use it for every `?next=` style redirect so it cannot become an open redirect.
 */
export function safeAppPath(path: string | null | undefined): string | null {
  if (!path) return null;
  return /^\/(?![/\\])/.test(path) ? path : null;
}
