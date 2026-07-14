import { Router } from 'express';
import { getRedis } from '../../lib/redis.js';
import { countCitizens } from '../users/service.js';
import { countIssuesByStatus } from '../issues/service.js';
import { countOpenPolls } from '../polls/service.js';
import { countCoveredStates } from '../geo/service.js';

export const analyticsRoutes: Router = Router();

/** Landing-page live counters. Redis-cached 60s; aggregates only (§8). */
analyticsRoutes.get('/stats/overview', async (_req, res) => {
  const redis = getRedis();
  const cached = await redis.get('stats:overview').catch(() => null);
  if (cached) {
    res.json(JSON.parse(cached));
    return;
  }
  const [issues, citizens, activePolls, regionsCovered] = await Promise.all([
    countIssuesByStatus(),
    countCitizens(),
    countOpenPolls(),
    countCoveredStates(),
  ]);
  const payload = {
    issues: issues.total,
    mandated: issues.mandated,
    citizens,
    activePolls,
    regionsCovered,
  };
  await redis.set('stats:overview', JSON.stringify(payload), 'EX', 60).catch(() => undefined);
  res.json(payload);
});
