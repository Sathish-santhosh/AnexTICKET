/**
 * Android App Links: lets the AnexSECURE engineer app open https://<portal>/engineer/welcome
 * links directly. Served only when the app's package and signing-cert fingerprints are set.
 *   ENGINEER_APP_ANDROID_PACKAGE   e.g. in.anexsecure.engineer
 *   ENGINEER_APP_ANDROID_SHA256    comma-separated SHA-256 cert fingerprints (AA:BB:...)
 */
export const dynamic = 'force-dynamic';

export function GET(): Response {
  const pkg = process.env.ENGINEER_APP_ANDROID_PACKAGE || process.env.NEXT_PUBLIC_ENGINEER_APP_ANDROID_PACKAGE;
  const fingerprints = (process.env.ENGINEER_APP_ANDROID_SHA256 ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!pkg || fingerprints.length === 0) {
    return new Response('App links are not configured', { status: 404 });
  }
  return Response.json([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: fingerprints },
    },
  ]);
}
