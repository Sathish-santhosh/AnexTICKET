import { HttpException, HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApiErrorDetail } from '@anexticket/shared';
import { sha256Hex } from '../../common/crypto/crypto.util';
import { AppException } from '../../common/exceptions/app-exception';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Phase 4f: Idempotency-Key for engineer actions (design pack 02 §297).
 * Keys live in `idempotency_keys` per user with a request fingerprint for
 * 7 days (longer than any offline period). The key row is inserted FIRST in
 * the action's own transaction, so a concurrent duplicate blocks on the unique
 * index until the first commits, then fails with P2002 and replays the first
 * outcome. Rejections of queued offline actions are stored too, so a retry
 * gets the same 409 instead of re-running anything.
 */
export const IDEMPOTENCY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

export interface IdemKey {
  userId: string;
  key: string;
  requestHash: string;
}

interface StoredOutcome {
  status: number;
  body: { code?: string; message?: string; details?: ApiErrorDetail[] } & Record<string, unknown>;
}

/** Validates the header and fingerprints the request; null when no key was sent. */
export function idemKey(
  userId: string,
  header: string | undefined,
  scope: string,
  body: unknown,
): IdemKey | null {
  if (header === undefined || header === '') return null;
  if (!IDEMPOTENCY_KEY_PATTERN.test(header)) {
    throw new AppException(
      'INVALID_IDEMPOTENCY_KEY',
      'Idempotency-Key must be 8–128 letters, digits, - or _',
      HttpStatus.BAD_REQUEST,
    );
  }
  return { userId, key: header, requestHash: sha256Hex(JSON.stringify({ scope, body })) };
}

/** The first outcome for this key, or null. A key reused for another request is refused. */
async function findOutcome(prisma: PrismaService, k: IdemKey): Promise<StoredOutcome | null> {
  const row = await prisma.idempotencyKey.findUnique({
    where: { userId_key: { userId: k.userId, key: k.key } },
  });
  if (!row) return null;
  if (row.expiresAt < new Date()) {
    // Expired: free the key so it can be claimed again
    await prisma.idempotencyKey.deleteMany({
      where: { userId: k.userId, key: k.key, expiresAt: { lt: new Date() } },
    });
    return null;
  }
  if (row.requestHash !== k.requestHash) {
    throw new AppException(
      'IDEMPOTENCY_KEY_REUSED',
      'This Idempotency-Key was already used for a different request',
      HttpStatus.CONFLICT,
    );
  }
  return { status: row.responseStatus, body: row.responseBody as StoredOutcome['body'] };
}

/** Records the outcome. Call first inside the transaction that makes the change. */
export async function claimKey(
  tx: Prisma.TransactionClient,
  k: IdemKey,
  status: number,
  body: Record<string, unknown>,
): Promise<void> {
  await tx.idempotencyKey.create({
    data: {
      userId: k.userId,
      key: k.key,
      requestHash: k.requestHash,
      responseStatus: status,
      responseBody: body as Prisma.InputJsonValue,
      expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
    },
  });
}

/** Body to store for a rejection (same shape the client got the first time). */
export function errorBody(err: HttpException): Record<string, unknown> {
  const res = err.getResponse();
  return typeof res === 'object' && res !== null ? (res as Record<string, unknown>) : { message: String(res) };
}

/**
 * Runs `run` at most once per key. A replay of a success calls `replay`
 * (fresh state); a replay of a stored rejection throws the same error again.
 */
export async function runOnce<T>(
  prisma: PrismaService,
  k: IdemKey | null,
  run: () => Promise<T>,
  replay: () => Promise<T>,
): Promise<T> {
  const fromOutcome = (o: StoredOutcome): Promise<T> => {
    if (o.status >= 400) {
      throw new AppException(o.body.code ?? 'REJECTED', o.body.message ?? 'Not applied', o.status, o.body.details ?? []);
    }
    return replay();
  };
  if (k) {
    const prior = await findOutcome(prisma, k);
    if (prior) return fromOutcome(prior);
  }
  try {
    return await run();
  } catch (err) {
    // Lost the race to a concurrent duplicate (P2002 on the key, or the state
    // it just changed): answer with the first outcome.
    if (k) {
      const prior = await findOutcome(prisma, k);
      if (prior) return fromOutcome(prior);
    }
    throw err;
  }
}
