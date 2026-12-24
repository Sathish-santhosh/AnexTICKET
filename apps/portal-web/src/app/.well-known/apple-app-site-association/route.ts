/**
 * iOS Universal Links for the AnexSECURE engineer app (onboarding links only).
 *   ENGINEER_APP_IOS_APP_ID   <TeamID>.<bundle id>, e.g. ABCDE12345.in.anexsecure.engineer
 * Must be served over https with no redirect and Content-Type application/json.
 */
export const dynamic = 'force-dynamic';

export function GET(): Response {
  const appId = process.env.ENGINEER_APP_IOS_APP_ID;
  if (!appId) {
    return new Response('Universal links are not configured', { status: 404 });
  }
  return Response.json({
    applinks: {
      details: [
        {
          // iOS 13+ format
          appIDs: [appId],
          components: [{ '/': '/engineer/welcome*', comment: 'Engineer onboarding link from the welcome email' }],
          // iOS 12 and older
          appID: appId,
          paths: ['/engineer/welcome*'],
        },
      ],
    },
  });
}
