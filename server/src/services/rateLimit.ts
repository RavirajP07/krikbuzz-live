import { Redis } from 'ioredis';
import { config } from '../config.js';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  check(key: string): Promise<RateLimitResult>;
  close(): Promise<void>;
}

/**
 * Sliding-window rate limiter enforcing max N events per windowMs (default: 5 msgs / 10s).
 * Uses in-memory timestamps on single node, or Redis ZSET when REDIS_URL is configured.
 */
export class InMemorySlidingWindowLimiter implements RateLimiter {
  private buckets = new Map<string, number[]>();

  constructor(
    private readonly maxEvents: number,
    private readonly windowMs: number,
  ) {}

  async check(key: string): Promise<RateLimitResult> {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    const hits = (this.buckets.get(key) ?? []).filter((t) => t > cutoff);

    if (hits.length >= this.maxEvents) {
      const oldest = hits[0];
      const retryAfterMs = Math.max(250, oldest + this.windowMs - now);
      this.buckets.set(key, hits);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }

    hits.push(now);
    this.buckets.set(key, hits);
    return {
      allowed: true,
      remaining: Math.max(0, this.maxEvents - hits.length),
      retryAfterSeconds: 0,
    };
  }

  async close(): Promise<void> {
    this.buckets.clear();
  }
}

class RedisSlidingWindowLimiter implements RateLimiter {
  private redis: Redis;

  constructor(
    redisUrl: string,
    private readonly maxEvents: number,
    private readonly windowMs: number,
  ) {
    this.redis = new Redis(redisUrl, { maxRetriesPerRequest: 2 });
    this.redis.on('error', (err: Error) => console.error('[ratelimit] Redis error:', err.message));
  }

  async check(key: string): Promise<RateLimitResult> {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    const redisKey = `krikbuzz:rl:${key}`;
    const member = `${now}-${Math.random().toString(36).slice(2, 8)}`;

    const pipe = this.redis.pipeline();
    pipe.zremrangebyscore(redisKey, 0, cutoff);
    pipe.zcard(redisKey);
    pipe.zrange(redisKey, 0, 0, 'WITHSCORES');
    const results = await pipe.exec();

    const count = Number(results?.[1]?.[1] ?? 0);
    if (count >= this.maxEvents) {
      const oldestArr = (results?.[2]?.[1] as string[]) ?? [];
      const oldestTs = oldestArr[1] ? Number(oldestArr[1]) : now;
      const retryAfterMs = Math.max(250, oldestTs + this.windowMs - now);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }

    await this.redis
      .pipeline()
      .zadd(redisKey, now, member)
      .pexpire(redisKey, this.windowMs + 1000)
      .exec();

    return {
      allowed: true,
      remaining: Math.max(0, this.maxEvents - count - 1),
      retryAfterSeconds: 0,
    };
  }

  async close(): Promise<void> {
    await this.redis.quit();
  }
}

export function createChatRateLimiter(): RateLimiter {
  const maxEvents = 5;
  const windowMs = 10_000;
  if (config.redisUrl) {
    return new RedisSlidingWindowLimiter(config.redisUrl, maxEvents, windowMs);
  }
  return new InMemorySlidingWindowLimiter(maxEvents, windowMs);
}
