import { TRENDING_HALF_LIFE_HOURS } from '@fifth-pillar/shared';
import { getRedis } from '../../lib/redis.js';
import { registerProcessor } from '../../lib/queue.js';
import { logger } from '../../lib/logger.js';
import { ancestryOf, getUnit } from '../geo/service.js';
import { Issue } from './model.js';

const BUCKET_TTL_SEC = 2 * 60 * 60; // safety: buckets die if the job stops

/**
 * §7.8 trending: engagement score with exponential decay (half-life 72h),
 * recomputed into Redis sorted sets. Buckets: `national` + `geo:{unitId}` for
 * every unit in a located issue's ancestry (ward + zone + city + state).
 * Decay anchor is the issue's last activity (updatedAt) — a Phase 1
 * approximation of per-event decay.
 */
export async function recomputeTrending(): Promise<number> {
  const redis = getRedis();
  const issues = await Issue.find({
    deletedAt: null,
    status: { $in: ['REPORTED', 'COMMUNITY_VERIFIED', 'CONSENSUS_BUILDING', 'MANDATED'] },
  })
    .sort({ updatedAt: -1 })
    .limit(1000);

  const buckets = new Map<string, Array<{ score: number; id: string }>>();
  const add = (bucket: string, id: string, score: number) => {
    const list = buckets.get(bucket) ?? [];
    list.push({ score, id });
    buckets.set(bucket, list);
  };

  for (const issue of issues) {
    const c = issue.counters;
    const engagement = c.confirmations * 3 + c.totalVotes * 2 + c.comments + c.followers * 2;
    if (engagement <= 0) continue;
    const ageHours = (Date.now() - issue.updatedAt.getTime()) / 3_600_000;
    const score = engagement * Math.pow(0.5, ageHours / TRENDING_HALF_LIFE_HOURS);

    if (issue.scope === 'national') add('trending:national', issue.id as string, score);
    if (issue.location) {
      const unit = await getUnit(issue.location.geoUnitId.toString()).catch(() => null);
      if (unit) {
        for (const ancestor of await ancestryOf(unit)) {
          add(`trending:geo:${ancestor.id as string}`, issue.id as string, score);
        }
      }
    }
  }

  for (const [bucket, entries] of buckets) {
    const args: Array<string | number> = [];
    for (const e of entries) args.push(e.score, e.id);
    await redis.del(bucket);
    await redis.zadd(bucket, ...(args as [number, string]));
    await redis.expire(bucket, BUCKET_TTL_SEC);
  }
  return buckets.size;
}

/** Top issue ids from a bucket ('national' or 'geo:{unitId}'). Empty if cold. */
export async function trendingIssues(bucket: string, limit: number): Promise<string[]> {
  try {
    return await getRedis().zrevrange(`trending:${bucket}`, 0, limit - 1);
  } catch {
    return [];
  }
}

export function registerTrendingJob(): void {
  registerProcessor('trending.recompute', async () => {
    const buckets = await recomputeTrending();
    logger.debug({ buckets }, 'trending recomputed');
  });
}
