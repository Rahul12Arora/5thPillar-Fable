import { createRequire } from 'node:module';
import { Redis } from 'ioredis';
import { env, isTest } from '../config/env.js';
import { logger } from './logger.js';

const require = createRequire(import.meta.url);

let client: Redis | null = null;

export function getRedis(): Redis {
  if (!client) {
    if (isTest) {
      // ioredis-mock keeps tests hermetic; the real client is wire-compatible.
      const RedisMock = require('ioredis-mock') as typeof Redis;
      client = new RedisMock();
    } else {
      client = new Redis(env.REDIS_URL, {
        maxRetriesPerRequest: 2,
        lazyConnect: true,
      });
    }
    client.on('error', (err) => logger.warn({ err: err.message }, 'redis error'));
  }
  return client;
}

export async function redisHealthy(): Promise<boolean> {
  try {
    const r = getRedis();
    if (r.status !== 'ready') await r.connect().catch(() => undefined);
    return (await r.ping()) === 'PONG';
  } catch {
    return false;
  }
}

export async function disconnectRedis(): Promise<void> {
  if (client) {
    await client.quit().catch(() => undefined);
    client = null;
  }
}
