import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { loadEnv } from '../config/env.config';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  public readonly client: Redis;

  constructor() {
    const env = loadEnv();
    this.client = new Redis(env.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      retryStrategy: (times) => Math.min(times * 100, 2000),
    });
    this.client.on('error', (err) => {
      this.logger.warn(`Redis/Valkey connection warning: ${err.message}`);
    });
  }

  async ensureConnected(): Promise<void> {
    if (this.client.status === 'wait') {
      await this.client.connect();
    }
  }

  async ping(): Promise<boolean> {
    try {
      await this.ensureConnected();
      const res = await this.client.ping();
      return res === 'PONG';
    } catch {
      return false;
    }
  }

  async getSessionEpoch(userId: string): Promise<number | null> {
    try {
      await this.ensureConnected();
      const val = await this.client.get(`auth:epoch:${userId}`);
      return val !== null ? Number(val) : null;
    } catch {
      return null;
    }
  }

  async setSessionEpoch(userId: string, epoch: number, ttlSeconds = 30): Promise<void> {
    try {
      await this.ensureConnected();
      await this.client.set(`auth:epoch:${userId}`, String(epoch), 'EX', ttlSeconds);
    } catch {
      // Cache failure falls back cleanly to PostgreSQL authority
    }
  }

  async invalidateSessionEpoch(userId: string): Promise<void> {
    try {
      await this.ensureConnected();
      await this.client.del(`auth:epoch:${userId}`);
    } catch {
      // Ignore cache delete failure; DB session_epoch is authoritative
    }
  }

  async getString(key: string): Promise<string | null> {
    await this.ensureConnected();
    return this.client.get(key);
  }

  async setString(key: string, value: string, ttlSeconds: number): Promise<void> {
    await this.ensureConnected();
    await this.client.set(key, value, 'EX', ttlSeconds);
  }

  async deleteKey(key: string): Promise<void> {
    await this.ensureConnected();
    await this.client.del(key);
  }

  /**
   * Sliding fixed-window atomic counter used for OTP & brute-force rate limits.
   */
  async incrementWindow(key: string, ttlSeconds: number): Promise<number> {
    await this.ensureConnected();
    const count = await this.client.incr(key);
    if (count === 1) {
      await this.client.expire(key, ttlSeconds);
    }
    return count;
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }
}
