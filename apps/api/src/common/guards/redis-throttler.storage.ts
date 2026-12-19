import { Injectable } from '@nestjs/common';
import { ThrottlerStorage } from '@nestjs/throttler';
import { ThrottlerStorageRecord } from '@nestjs/throttler/dist/throttler-storage-record.interface';
import { RedisService } from '../../redis/redis.service';

@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  constructor(private readonly redis: RedisService) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const namespaced = `throttle:${throttlerName}:${key}`;
    const blockKey = `${namespaced}:blocked`;
    const ttlSeconds = Math.max(1, Math.ceil(ttl / 1000));
    const blockSeconds = Math.max(1, Math.ceil(blockDuration / 1000));

    try {
      await this.redis.ensureConnected();
      const blockedTtl = await this.redis.client.ttl(blockKey);
      if (blockedTtl > 0) {
        return {
          totalHits: limit + 1,
          timeToExpire: ttlSeconds,
          isBlocked: true,
          timeToBlockExpire: blockedTtl,
        };
      }

      const hits = await this.redis.incrementWindow(namespaced, ttlSeconds);
      const remainingTtl = Math.max(1, await this.redis.client.ttl(namespaced));

      if (hits > limit && blockDuration > 0) {
        await this.redis.client.set(blockKey, '1', 'EX', blockSeconds);
        return {
          totalHits: hits,
          timeToExpire: remainingTtl,
          isBlocked: true,
          timeToBlockExpire: blockSeconds,
        };
      }

      return {
        totalHits: hits,
        timeToExpire: remainingTtl,
        isBlocked: false,
        timeToBlockExpire: 0,
      };
    } catch {
      // Fail-open on transient cache hiccup so valid users aren't completely locked out
      return {
        totalHits: 1,
        timeToExpire: ttlSeconds,
        isBlocked: false,
        timeToBlockExpire: 0,
      };
    }
  }
}
