import type { PrismaService } from '../../prisma/prisma.service';

export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_MINUTES = 15;

export function isLocked(user: { lockedUntil: Date | null }): boolean {
  return Boolean(user.lockedUntil && user.lockedUntil.getTime() > Date.now());
}

/**
 * Counts one wrong password atomically and locks the account once the limit is hit.
 * Shared by every password check (portal/desk login, partner onboarding sign-in) so no
 * path can be used to guess passwords without the lockout. Never clears an existing lock.
 */
export async function recordFailedPassword(prisma: PrismaService, userId: string): Promise<void> {
  const { failedLoginCount } = await prisma.user.update({
    where: { id: userId },
    data: { failedLoginCount: { increment: 1 } },
    select: { failedLoginCount: true },
  });
  if (failedLoginCount >= MAX_FAILED_LOGINS) {
    await prisma.user.update({
      where: { id: userId },
      data: { lockedUntil: new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000) },
    });
  }
}
