import { registerProcessor } from '../../lib/queue.js';
import { logger } from '../../lib/logger.js';
import { openPollsForScan, topIpShare, topRegionShare, votesSince } from '../polls/service.js';
import { signupsSince } from '../users/service.js';
import { AnalyticsEvent, trackEvent } from '../analytics/model.js';

/**
 * §7.4 velocity heuristics — async job, never blocks a vote. National polls
 * are the highest-value astroturf target, so their thresholds are tighter.
 * Alerts land in analytics_events (§5.19) and surface on /mod.
 */
const THRESHOLDS = {
  national: { votesPerHour: 200, ipShare: 0.3, ipMinVotes: 20, regionShare: 0.6, regionMinLocated: 20 },
  local: { votesPerHour: 500, ipShare: 0.5, ipMinVotes: 20 },
};
const SIGNUP_BURST_PER_HOUR = 100;

async function alertOnce(
  kind: string,
  key: string,
  payload: Record<string, unknown>,
  scope: string | null,
): Promise<boolean> {
  // One alert per (kind, key) per 24h so the queue doesn't drown moderators.
  const dayAgo = new Date(Date.now() - 24 * 3_600_000);
  const existing = await AnalyticsEvent.findOne({
    type: 'velocity_alert',
    'payload.kind': kind,
    'payload.key': key,
    at: { $gte: dayAgo },
  });
  if (existing) return false;
  await trackEvent({ type: 'velocity_alert', scope, payload: { kind, key, ...payload } });
  return true;
}

export async function runIntegrityScan(): Promise<number> {
  let alerts = 0;
  const hourAgo = new Date(Date.now() - 3_600_000);

  for (const poll of await openPollsForScan()) {
    const isNational = poll.scope === 'national';
    const t = isNational ? THRESHOLDS.national : THRESHOLDS.local;

    const lastHour = await votesSince(poll.id, hourAgo);
    if (lastHour > t.votesPerHour) {
      if (await alertOnce('vote_velocity', poll.id, { pollId: poll.id, lastHour, threshold: t.votesPerHour }, poll.scope)) alerts += 1;
    }

    if (poll.totalVotes >= t.ipMinVotes) {
      const share = await topIpShare(poll.id);
      if (share > t.ipShare) {
        if (await alertOnce('ip_concentration', poll.id, { pollId: poll.id, share: Number(share.toFixed(2)), votes: poll.totalVotes }, poll.scope)) alerts += 1;
      }
    }

    if (isNational) {
      const { located, share } = await topRegionShare(poll.id);
      if (located >= THRESHOLDS.national.regionMinLocated && share > THRESHOLDS.national.regionShare) {
        if (await alertOnce('region_domination', poll.id, { pollId: poll.id, share: Number(share.toFixed(2)), located }, poll.scope)) alerts += 1;
      }
    }
  }

  const signups = await signupsSince(hourAgo);
  if (signups > SIGNUP_BURST_PER_HOUR) {
    if (await alertOnce('signup_burst', new Date().toISOString().slice(0, 13), { signups }, null)) alerts += 1;
  }

  if (alerts > 0) logger.warn({ alerts }, 'integrity scan raised alerts');
  return alerts;
}

export async function listAlerts(limit: number) {
  const docs = await AnalyticsEvent.find({ type: 'velocity_alert' }).sort({ at: -1 }).limit(limit);
  return docs.map((d) => ({ id: d.id as string, scope: d.scope, payload: d.payload, at: d.at }));
}

export function registerIntegrityJobs(): void {
  registerProcessor('integrity.scan', async () => {
    await runIntegrityScan();
  });
}
