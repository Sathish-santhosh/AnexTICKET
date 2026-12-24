/**
 * Returns `path` only when it is a same-origin app path ("/x", not "//host" or "/\host").
 * Prevents open redirects on every `?next=` parameter.
 */
export function safeAppPath(path: string | null | undefined): string | null {
  if (!path) return null;
  return /^\/(?![/\\])/.test(path) ? path : null;
}

export function isPartnerOnlyPath(path: string): boolean {
  const clean = path.split('?')[0].split('#')[0];
  return clean === '/partner' || clean.startsWith('/partner/');
}

/**
 * Resolves the post-login destination for ADMIN and PARTNER_USER roles while
 * preventing cross-role redirects or loops back to /login and /apply.
 */
export function resolveOpsPostLoginPath(
  userType: string,
  rawNext: string | null | undefined,
): string {
  const safe = safeAppPath(rawNext);
  if (userType === 'PARTNER_USER') {
    if (safe && isPartnerOnlyPath(safe)) return safe;
    return '/partner';
  }
  if (!safe) return '/';
  const clean = safe.split('?')[0].split('#')[0];
  if (clean === '/login' || clean === '/apply' || isPartnerOnlyPath(safe)) {
    return '/';
  }
  return safe;
}
