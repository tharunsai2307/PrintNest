import Redis from 'ioredis';
import { env } from '../config/env';

let redisClient: Redis | null = null;
let redisReady = false;

export function getRedisClient(): Redis | null {
  return redisReady ? redisClient : null;
}

export async function initRedis(logger?: { info: (msg: string) => void; warn: (msg: string) => void }): Promise<void> {
  if (!env.REDIS_URL) {
    logger?.info('REDIS_URL not configured; running with in-memory rate limiting and no cache');
    return;
  }

  try {
    redisClient = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: 2,
      lazyConnect: true,
    });

    redisClient.on('error', (err) => {
      redisReady = false;
      logger?.warn(`Redis error: ${err.message}`);
    });

    redisClient.on('ready', () => {
      redisReady = true;
    });

    await redisClient.connect();
    redisReady = true;
    logger?.info('Redis connected');
  } catch (err) {
    redisReady = false;
    redisClient = null;
    const msg = err instanceof Error ? err.message : 'unknown error';
    logger?.warn(`Redis unavailable (${msg}); continuing without Redis cache`);
  }
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  if (!redisReady || !redisClient) return null;
  try {
    const raw = await redisClient.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function cacheSet(key: string, value: unknown, ttlSeconds = 60): Promise<void> {
  if (!redisReady || !redisClient) return;
  try {
    await redisClient.set(key, JSON.stringify(value), 'EX', ttlSeconds);
  } catch {
    // Non-fatal cache write failure
  }
}

export async function cacheDelete(...keys: string[]): Promise<void> {
  if (!redisReady || !redisClient || keys.length === 0) return;
  try {
    await redisClient.del(...keys);
  } catch {
    // Non-fatal cache invalidation failure
  }
}
