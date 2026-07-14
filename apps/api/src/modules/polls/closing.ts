import mongoose from 'mongoose';
import { MANDATE_SEVERITY_FLOORS } from '@fifth-pillar/shared';
import { eventBus } from '../../lib/event-bus.js';
import { getSetting, SETTING_KEYS } from '../../lib/settings.js';
import { registerProcessor } from '../../lib/queue.js';
import { logger } from '../../lib/logger.js';
import { ancestorAtLevel } from '../geo/service.js';
import { applyPollOutcome } from '../issues/service.js';
import { locationStats } from '../users/service.js';
import { recomputeGeoStats } from '../geo/service.js';
import { Poll, Vote, type PollDoc } from './model.js';
import { activeUsersDenominator, announceOpened } from './service.js';
import { evaluateLocationQuorum, evaluateNationalQuorum } from './quorum.js';

/**
 * §7.3 closing job: distribution is computed HERE for the first time, the
 * immutable resultsSnapshot is written inside a transaction, and the state
 * machine + severity score are driven off the outcome.
 */
export async function closePoll(poll: PollDoc): Promise<void> {
  const session = await mongoose.startSession();
  let snapshot: NonNullable<PollDoc['resultsSnapshot']> | null = null;
  try {
    session.startTransaction();

    // Guard against double-close (job overlap): only an open poll transitions.
    const fresh = await Poll.findOne({ _id: poll._id, status: 'open' }).session(session);
    if (!fresh) {
      await session.abortTransaction();
      return;
    }

    const rows = await Vote.aggregate<{ _id: string; n: number; verified: number }>([
      { $match: { pollId: poll._id } },
      {
        $group: {
          _id: '$choice',
          n: { $sum: 1 },
          verified: { $sum: { $cond: [{ $eq: ['$voterTierAtCast', 'L2'] }, 1, 0] } },
        },
      },
    ]).session(session);

    const distribution: Record<string, number> = {};
    let totalVotes = 0;
    let verifiedVotes = 0;
    for (const row of rows) {
      distribution[row._id] = row.n;
      totalVotes += row.n;
      verifiedVotes += row.verified;
    }

    // Exact breadth recount (§7.3): distinct breadthLevel regions of located voters.
    let distinctRegions: number | null = null;
    if (poll.scope === 'national' && poll.quorum.breadthLevel) {
      const unitIds = (await Vote.distinct('locationAtCast.geoUnitId', { pollId: poll._id }).session(
        session,
      )) as Array<mongoose.Types.ObjectId | null>;
      const regions = new Set<string>();
      for (const unitId of unitIds) {
        if (!unitId) continue;
        const region = await ancestorAtLevel(unitId.toString(), poll.quorum.breadthLevel).catch(() => null);
        if (region) regions.add(region.id as string);
      }
      distinctRegions = regions.size;
    }

    let quorumMet: boolean;
    let areaShare: number | null = null;
    if (poll.scope === 'national') {
      quorumMet = evaluateNationalQuorum(
        {
          minTotalVotes: poll.quorum.minTotalVotes,
          minVerifiedVotes: poll.quorum.minVerifiedVotes,
          minDistinctRegions: poll.quorum.minDistinctRegions ?? 1,
        },
        { totalVotes, verifiedVotes, distinctRegions: distinctRegions ?? 0 },
      ).met;
    } else {
      const result = evaluateLocationQuorum(
        {
          minTotalVotes: poll.quorum.minTotalVotes,
          minVerifiedVotes: poll.quorum.minVerifiedVotes,
          minActiveAreaShare: poll.quorum.minActiveAreaShare ?? 1,
        },
        { totalVotes, verifiedVotes, activeUsers30d: await activeUsersDenominator(poll) },
      );
      quorumMet = result.met;
      areaShare = Number(result.areaShare.toFixed(4));
    }

    let severityMean: number | null = null;
    if (poll.type === 'severity_scale' && totalVotes > 0) {
      const weighted = Object.entries(distribution).reduce((sum, [k, n]) => sum + Number(k) * n, 0);
      severityMean = Number((weighted / totalVotes).toFixed(2));
    }

    snapshot = {
      distribution,
      totalVotes,
      verifiedVotes,
      distinctRegions,
      areaShare,
      quorumMet,
      severityMean,
      closedAt: new Date(),
    };

    await Poll.updateOne(
      { _id: poll._id, status: 'open' },
      {
        status: 'closed',
        resultsSnapshot: snapshot,
        'liveCounters.totalVotes': totalVotes,
        'liveCounters.verifiedVotes': verifiedVotes,
        ...(distinctRegions !== null ? { 'liveCounters.distinctRegions': distinctRegions } : {}),
      },
      { session },
    );
    await session.commitTransaction();
  } catch (err) {
    await session.abortTransaction().catch(() => undefined);
    throw err;
  } finally {
    await session.endSession();
  }

  // Post-commit fan-out: timeline events, issue counters/severity, mandate.
  const issueId = poll.issueId.toString();
  await eventBus.emit('poll.closed', { pollId: poll.id as string, issueId });
  await eventBus.emit('poll.result', {
    pollId: poll.id as string,
    issueId,
    distribution: snapshot.distribution,
    totalVotes: snapshot.totalVotes,
    verifiedVotes: snapshot.verifiedVotes,
    distinctRegions: snapshot.distinctRegions,
    quorumMet: snapshot.quorumMet,
  });

  // §7.1: MANDATED needs full quorum AND the per-scope severity floor (admin-tunable).
  const floors = await getSetting(SETTING_KEYS.mandateFloors, MANDATE_SEVERITY_FLOORS);
  const floor = floors[poll.scope] ?? MANDATE_SEVERITY_FLOORS[poll.scope];
  const mandate =
    snapshot.quorumMet &&
    poll.type === 'severity_scale' &&
    snapshot.severityMean !== null &&
    snapshot.severityMean >= floor;

  await applyPollOutcome(issueId, {
    totalVotes: snapshot.totalVotes,
    verifiedVotes: snapshot.verifiedVotes,
    distinctRegions: snapshot.distinctRegions ?? 0,
    severityScore: snapshot.severityMean !== null ? Math.round(snapshot.severityMean * 20) : null,
    mandate,
    mandateReason: mandate
      ? `Quorum met with mean severity ${snapshot.severityMean} (floor ${floor})`
      : null,
  });

  logger.info({ pollId: poll.id, quorumMet: snapshot.quorumMet, mandate }, 'poll closed');
}

/** Opens due scheduled polls and closes due open polls. Runs every minute. */
export async function sweepPolls(): Promise<{ opened: number; closed: number }> {
  const now = new Date();
  let opened = 0;
  const toOpen = await Poll.find({ status: 'scheduled', startsAt: { $lte: now } });
  for (const poll of toOpen) {
    const res = await Poll.updateOne({ _id: poll._id, status: 'scheduled' }, { status: 'open' });
    if (res.modifiedCount === 1) {
      await announceOpened(poll, null);
      opened += 1;
    }
  }

  let closed = 0;
  const toClose = await Poll.find({ status: 'open', endsAt: { $lte: now } });
  for (const poll of toClose) {
    await closePoll(poll).catch((err) => logger.error({ err, pollId: poll.id }, 'poll close failed'));
    closed += 1;
  }
  return { opened, closed };
}

export function registerPollJobs(): void {
  registerProcessor('polls.sweep', async () => {
    await sweepPolls();
  });
  registerProcessor('geo.stats', async () => {
    await recomputeGeoStats(await locationStats());
  });
}
