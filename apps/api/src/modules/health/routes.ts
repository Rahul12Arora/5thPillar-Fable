import { Router } from 'express';
import { mongoHealthy } from '../../lib/db.js';
import { redisHealthy } from '../../lib/redis.js';

export const healthRoutes: Router = Router();

/** Liveness: process is up. Safe for load-balancer checks. */
healthRoutes.get('/health', (_req, res) => {
  res.json({ status: 'ok', uptime: process.uptime(), version: process.env.npm_package_version });
});

/** Readiness: dependencies reachable. 503 until Mongo + Redis respond. */
healthRoutes.get('/health/ready', async (_req, res) => {
  const [mongo, redis] = await Promise.all([mongoHealthy(), redisHealthy()]);
  const ready = mongo && redis;
  res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'degraded', mongo, redis });
});
