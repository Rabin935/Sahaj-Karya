import Redis from "ioredis";
import { env } from "../config/env";
import { logger } from "./logger";

/**
 * Thin key-value abstraction used for login rate limiting, account lockout,
 * the refresh-token blacklist/session store, and step-up auth challenges.
 * Backed by Redis (per the architecture doc) when REDIS_URL is reachable,
 * and transparently falls back to an in-memory store for local dev so the
 * app still runs without a Redis instance running.
 */
interface KvStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  incr(key: string, ttlSeconds?: number): Promise<number>;
  del(key: string): Promise<void>;
}

class MemoryKvStore implements KvStore {
  private store = new Map<string, { value: string; expiresAt: number | null }>();

  private isExpired(entry: { expiresAt: number | null }) {
    return entry.expiresAt !== null && entry.expiresAt < Date.now();
  }

  async get(key: string): Promise<string | null> {
    const entry = this.store.get(key);
    if (!entry || this.isExpired(entry)) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    this.store.set(key, {
      value,
      expiresAt: ttlSeconds ? Date.now() + ttlSeconds * 1000 : null,
    });
  }

  async incr(key: string, ttlSeconds?: number): Promise<number> {
    const current = await this.get(key);
    const next = (current ? parseInt(current, 10) : 0) + 1;
    await this.set(key, String(next), ttlSeconds);
    return next;
  }

  async del(key: string): Promise<void> {
    this.store.delete(key);
  }
}

class RedisKvStore implements KvStore {
  constructor(private client: Redis) {}

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (ttlSeconds) {
      await this.client.set(key, value, "EX", ttlSeconds);
    } else {
      await this.client.set(key, value);
    }
  }

  async incr(key: string, ttlSeconds?: number): Promise<number> {
    const next = await this.client.incr(key);
    if (next === 1 && ttlSeconds) {
      await this.client.expire(key, ttlSeconds);
    }
    return next;
  }

  async del(key: string): Promise<void> {
    await this.client.del(key);
  }
}

function createStore(): KvStore {
  if (!env.redisUrl) {
    logger.warn("REDIS_URL not set — using in-memory KV store (dev only, not for multi-instance deployments)");
    return new MemoryKvStore();
  }

  const client = new Redis(env.redisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    retryStrategy: () => null, // don't keep retrying forever in dev
  });

  client.on("error", (err) => {
    logger.warn(`Redis connection error, falling back to in-memory store: ${err.message}`);
  });

  client.connect().catch(() => {
    // handled by 'error' listener + fallback below
  });

  // Wrap so that if Redis is down, calls degrade to the in-memory store instead of throwing.
  const fallback = new MemoryKvStore();
  const redisStore = new RedisKvStore(client);

  const guarded: KvStore = {
    async get(key) {
      try {
        return await redisStore.get(key);
      } catch {
        return fallback.get(key);
      }
    },
    async set(key, value, ttl) {
      try {
        await redisStore.set(key, value, ttl);
      } catch {
        await fallback.set(key, value, ttl);
      }
    },
    async incr(key, ttl) {
      try {
        return await redisStore.incr(key, ttl);
      } catch {
        return fallback.incr(key, ttl);
      }
    },
    async del(key) {
      try {
        await redisStore.del(key);
      } catch {
        await fallback.del(key);
      }
    },
  };

  return guarded;
}

export const kvStore = createStore();
