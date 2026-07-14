import type { RequestHandler } from 'express';
import { sha256 } from '../lib/crypto.js';
import { getRedis } from '../lib/redis.js';
import { logger } from '../lib/logger.js';
import { AppError } from './error.js';

interface RateLimitOptions {
  name: string;
  limit: number;
  windowSec: number;
  /** Defaults to salted IP hash (§8.5 — raw IPs are never persisted). */
  keyFn?: (req: Parameters<RequestHandler>[0]) => string;
}

/**
 * Fixed-window Redis rate limiter (INCR + EXPIRE). Shared across API nodes —
 * never in-memory (§4 horizontal-scaling rules). Fails open if Redis is down
 * so an infra blip cannot take the API with it.
 */
export function rateLimit(opts: RateLimitOptions): RequestHandler {
  return async (req, _res, next) => {
    const key = `rl:${opts.name}:${opts.keyFn ? opts.keyFn(req) : sha256(req.ip ?? 'unknown')}`;
    try {
      const redis = getRedis();
      const count = await redis.incr(key);
      if (count === 1) await redis.expire(key, opts.windowSec);
      if (count > opts.limit) {
        next(new AppError(429, 'RATE_LIMITED', 'Too many requests, slow down'));
        return;
      }
    } catch (err) {
      logger.warn({ err: (err as Error).message, limiter: opts.name }, 'rate limiter unavailable');
    }
    next();
  };
}

/** Programmatic variant for service-layer limits (e.g. OTP per phone). */
export async function consumeLimit(name: string, key: string, limit: number, windowSec: number): Promise<boolean> {
  try {
    const redis = getRedis();
    const redisKey = `rl:${name}:${key}`;
    const count = await redis.incr(redisKey);
    if (count === 1) await redis.expire(redisKey, windowSec);
    return count <= limit;
  } catch (err) {
    logger.warn({ err: (err as Error).message, limiter: name }, 'rate limiter unavailable');
    return true;
  }
}
