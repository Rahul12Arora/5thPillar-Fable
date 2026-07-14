import mongoose, { Types } from 'mongoose';
import {
  DEFAULT_LOCATION_QUORUM,
  DEFAULT_NATIONAL_QUORUM,
  DEFAULT_POLL_DURATION_DAYS,
  PHONE_COUNTRY_ALLOW_LIST,
  type IssueScope,
  type PollType,
} from '@fifth-pillar/shared';
import { AppError } from '../../middleware/error.js';
import { eventBus } from '../../lib/event-bus.js';
import { getRedis } from '../../lib/redis.js';
import { getSetting, SETTING_KEYS } from '../../lib/settings.js';
import { logger } from '../../lib/logger.js';
import { ancestorAtLevel, ancestryOf, getUnit } from '../geo/service.js';
import { findById as findUserById } from '../users/service.js';
import { getIssueById } from '../issues/service.js';
import { transitionIssue } from '../issues/state-machine.js';
import { Poll, Vote, type PollDoc } from './model.js';

// ── Creation (§6 POST /issues/:id/polls) ─────────────────────────────────────

export interface CreatePollInput {
  type: PollType;
  question: string;
  options?: Array<{ key: string; label: string }>;
  scaleConfig?: { min: number; max: number; labels: string[] };
  startsAt?: Date;
  endsAt?: Date;
  quorum?: Partial<{
    minTotalVotes: number;
    minVerifiedVotes: number;
    minActiveAreaShare: number;
    minDistinctRegions: number;
  }>;
}

const DEFAULT_SEVERITY_LABELS = ['Minor', 'Noticeable', 'Serious', 'Severe', 'Critical'];

export async function createPoll(
  issueId: string,
  actorId: string | null,
  input: CreatePollInput,
  trigger: 'moderator' | 'auto_confirmation_threshold' = 'moderator',
): Promise<PollDoc> {
  const issue = await getIssueById(issueId);
  if (!['COMMUNITY_VERIFIED', 'CONSENSUS_BUILDING'].includes(issue.status)) {
    throw new AppError(409, 'ISSUE_NOT_POLLABLE', `Polls open on community-verified issues (issue is ${issue.status})`);
  }

  // Scope + electorate inherited from the issue at creation (§5.8).
  const scope: IssueScope = issue.scope;
  const geoUnitIds =
    scope === 'national'
      ? []
      : issue.affectedGeoUnitIds.length > 0
        ? issue.affectedGeoUnitIds
        : issue.location
          ? [issue.location.geoUnitId]
          : [];
  if (scope !== 'national' && geoUnitIds.length === 0) {
    throw new AppError(500, 'SCOPE_INCONSISTENT', 'Location-scoped issue has no geo units');
  }

  // §6 admin: separate default sets per scope family, runtime-configurable.
  const nationalDefaults = await getSetting(SETTING_KEYS.quorumNational, DEFAULT_NATIONAL_QUORUM);
  const locationDefaults = await getSetting(SETTING_KEYS.quorumLocation, DEFAULT_LOCATION_QUORUM);
  const quorum =
    scope === 'national'
      ? {
          minTotalVotes: input.quorum?.minTotalVotes ?? nationalDefaults.minTotalVotes,
          minVerifiedVotes: input.quorum?.minVerifiedVotes ?? nationalDefaults.minVerifiedVotes,
          minActiveAreaShare: null,
          minDistinctRegions: input.quorum?.minDistinctRegions ?? nationalDefaults.minDistinctRegions,
          breadthLevel: nationalDefaults.breadthLevel ?? DEFAULT_NATIONAL_QUORUM.breadthLevel,
        }
      : {
          minTotalVotes: input.quorum?.minTotalVotes ?? locationDefaults.minTotalVotes,
          minVerifiedVotes: input.quorum?.minVerifiedVotes ?? locationDefaults.minVerifiedVotes,
          minActiveAreaShare: input.quorum?.minActiveAreaShare ?? locationDefaults.minActiveAreaShare,
          minDistinctRegions: null,
          breadthLevel: null,
        };

  let options: Array<{ key: string; label: string }> = [];
  let scaleConfig: PollDoc['scaleConfig'] = null;
  if (input.type === 'severity_scale') {
    scaleConfig = input.scaleConfig ?? { min: 1, max: 5, labels: DEFAULT_SEVERITY_LABELS };
  } else if (input.type === 'binary') {
    options = input.options ?? [
      { key: 'yes', label: 'Yes' },
      { key: 'no', label: 'No' },
    ];
    if (options.length !== 2) throw new AppError(400, 'OPTIONS_INVALID', 'Binary polls need exactly 2 options');
  } else {
    options = input.options ?? [];
    if (options.length < 2 || options.length > 8) {
      throw new AppError(400, 'OPTIONS_INVALID', 'Multi-option polls need 2–8 options');
    }
  }

  const startsAt = input.startsAt ?? new Date();
  const endsAt = input.endsAt ?? new Date(startsAt.getTime() + DEFAULT_POLL_DURATION_DAYS * 86_400_000);
  if (endsAt.getTime() <= startsAt.getTime()) {
    throw new AppError(400, 'WINDOW_INVALID', 'endsAt must be after startsAt');
  }

  const poll = await Poll.create({
    issueId: issue._id,
    type: input.type,
    question: input.question,
    options,
    scaleConfig,
    scope,
    eligibility: { minTier: 'L1', geoUnitIds },
    quorum,
    startsAt,
    endsAt,
    status: startsAt.getTime() <= Date.now() ? 'open' : 'scheduled',
    createdBy: actorId ? new Types.ObjectId(actorId) : null,
    trigger,
  });

  if (poll.status === 'open') await announceOpened(poll, actorId);
  return poll;
}

/** POLL_OPENED event + COMMUNITY_VERIFIED → CONSENSUS_BUILDING (§7.1). */
export async function announceOpened(poll: PollDoc, actorId: string | null): Promise<void> {
  await eventBus.emit('poll.opened', {
    pollId: poll.id as string,
    issueId: poll.issueId.toString(),
    type: poll.type,
    question: poll.question,
    endsAt: poll.endsAt.toISOString(),
    actorId,
  });
  const issue = await getIssueById(poll.issueId.toString());
  if (issue.status === 'COMMUNITY_VERIFIED') {
    await transitionIssue(issue, 'CONSENSUS_BUILDING', { type: 'system', id: null }, 'A structured poll opened');
  }
}

// ── Read paths (hidden distribution, §3 Decision 4) ──────────────────────────

export async function getPollById(id: string): Promise<PollDoc> {
  const poll = Types.ObjectId.isValid(id) ? await Poll.findById(id) : null;
  if (!poll) throw new AppError(404, 'POLL_NOT_FOUND', 'Poll not found');
  return poll;
}

export async function activeUsersDenominator(poll: PollDoc): Promise<number> {
  let sum = 0;
  for (const id of poll.eligibility.geoUnitIds) {
    const unit = await getUnit(id.toString()).catch(() => null);
    sum += unit?.stats?.activeUsers30d ?? 0;
  }
  return sum;
}

/**
 * The ONLY poll serializer. While a poll is open it emits participation
 * counts and quorum progress — never a distribution (there is none to emit;
 * see model note). The snapshot appears only once status is closed.
 */
export async function toPublicPoll(poll: PollDoc) {
  const isNational = poll.scope === 'national';
  const areaDenominator = isNational ? null : await activeUsersDenominator(poll);
  const base = {
    id: poll.id as string,
    issueId: poll.issueId.toString(),
    type: poll.type,
    question: poll.question,
    options: poll.options,
    scaleConfig: poll.scaleConfig,
    scope: poll.scope,
    status: poll.status,
    startsAt: poll.startsAt,
    endsAt: poll.endsAt,
    eligibility: {
      minTier: poll.eligibility.minTier,
      geoUnitIds: poll.eligibility.geoUnitIds.map((id) => id.toString()),
    },
    quorum: poll.quorum,
    participation: {
      totalVotes: poll.liveCounters.totalVotes,
      verifiedVotes: poll.liveCounters.verifiedVotes,
      distinctRegions: isNational ? poll.liveCounters.distinctRegions : null,
      areaShare:
        !isNational && areaDenominator && areaDenominator > 0
          ? Number((poll.liveCounters.totalVotes / areaDenominator).toFixed(4))
          : null,
    },
  };
  return poll.status === 'closed' || poll.status === 'voided'
    ? { ...base, resultsSnapshot: poll.resultsSnapshot, voidReason: poll.voidReason }
    : base;
}

export async function listPollsForIssue(issueId: string) {
  const polls = await Poll.find({ issueId: new Types.ObjectId(issueId) }).sort({ createdAt: -1 }).limit(20);
  return Promise.all(polls.map(toPublicPoll));
}

// ── Voting (§7.3: Mongo transaction; §3 Decision 8 eligibility) ──────────────

function validateChoice(poll: PollDoc, rawChoice: string | number): string {
  const choice = String(rawChoice);
  if (poll.type === 'severity_scale') {
    const n = Number(choice);
    const { min, max } = poll.scaleConfig!;
    if (!Number.isInteger(n) || n < min || n > max) {
      throw new AppError(400, 'CHOICE_INVALID', `Choice must be an integer ${min}–${max}`);
    }
    return choice;
  }
  if (!poll.options.some((o) => o.key === choice)) {
    throw new AppError(400, 'CHOICE_INVALID', 'Choice is not one of the poll options');
  }
  return choice;
}

export async function castVote(
  pollId: string,
  userId: string,
  rawChoice: string | number,
  ctx: { ipHash: string; deviceFingerprintHash: string | null },
): Promise<void> {
  const poll = await getPollById(pollId);
  const now = Date.now();
  if (poll.status !== 'open' || now < poll.startsAt.getTime() || now >= poll.endsAt.getTime()) {
    throw new AppError(409, 'POLL_NOT_OPEN', 'This poll is not accepting votes');
  }
  const choice = validateChoice(poll, rawChoice);

  const user = await findUserById(userId);
  if (user.status !== 'active') throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Account is not active');
  if (user.verificationTier === 'L0') throw new AppError(403, 'TIER_TOO_LOW', 'Voting opens at L1 (verified phone)');
  // In-country gate re-checked at vote time (§7.4).
  if (!(PHONE_COUNTRY_ALLOW_LIST as readonly string[]).includes(user.phoneCountry)) {
    throw new AppError(403, 'PHONE_COUNTRY_NOT_ALLOWED', 'Voting requires an in-country verified number');
  }

  const isLocationScoped = poll.eligibility.geoUnitIds.length > 0;
  if (isLocationScoped) {
    // National polls skip every location check; location-scoped polls require
    // a matching declared location set BEFORE the poll opened (§3 Decision 8).
    if (!user.location) {
      throw new AppError(403, 'LOCATION_REQUIRED', 'This poll is limited to residents of its area — set your location (national polls need none)');
    }
    if (user.location.changedAt.getTime() > poll.startsAt.getTime()) {
      throw new AppError(403, 'LOCATION_CHANGED_AFTER_OPEN', 'Location changes after a poll opens do not grant eligibility for it');
    }
    const userUnit = await getUnit(user.location.geoUnitId.toString());
    const chainIds = new Set((await ancestryOf(userUnit)).map((u) => u.id as string));
    const eligible = poll.eligibility.geoUnitIds.some((id) => chainIds.has(id.toString()));
    if (!eligible) {
      throw new AppError(403, 'LOCATION_NOT_ELIGIBLE', 'Your declared location is outside this poll’s area');
    }
  }

  // §7.3: vote insert + live-counter increment in one transaction. The unique
  // {pollId,userId} index is the final anti-double-vote guard.
  const session = await mongoose.startSession();
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        session.startTransaction();
        await Vote.create(
          [
            {
              pollId: poll._id,
              userId: user._id,
              choice,
              voterTierAtCast: user.verificationTier,
              locationAtCast: user.location
                ? { geoUnitId: user.location.geoUnitId, level: user.location.level }
                : null,
              castAt: new Date(),
              integrity: {
                ipHash: ctx.ipHash,
                deviceFingerprintHash: ctx.deviceFingerprintHash,
                phoneCountryAtCast: user.phoneCountry,
                velocityFlag: false,
              },
            },
          ],
          { session },
        );
        await Poll.updateOne(
          { _id: poll._id },
          {
            $inc: {
              'liveCounters.totalVotes': 1,
              ...(user.verificationTier === 'L2' ? { 'liveCounters.verifiedVotes': 1 } : {}),
            },
          },
          { session },
        );
        await session.commitTransaction();
        break;
      } catch (err) {
        await session.abortTransaction().catch(() => undefined);
        if ((err as { code?: number }).code === 11000) {
          throw new AppError(409, 'ALREADY_VOTED', 'You have already voted in this poll');
        }
        const transient = (err as { errorLabels?: string[] }).errorLabels?.includes('TransientTransactionError');
        if (transient && attempt < 3) continue;
        throw err;
      }
    }
  } finally {
    await session.endSession();
  }

  // Live breadth counter (§7.3): Redis set of breadthLevel regions —
  // best-effort display value; the closing job recomputes it exactly.
  if (poll.scope === 'national' && user.location && poll.quorum.breadthLevel) {
    try {
      const region = await ancestorAtLevel(user.location.geoUnitId.toString(), poll.quorum.breadthLevel);
      if (region) {
        const redis = getRedis();
        const key = `poll:${poll.id}:breadth`;
        await redis.sadd(key, region.id as string);
        await redis.expire(key, 90 * 86_400);
        const count = await redis.scard(key);
        await Poll.updateOne({ _id: poll._id }, { 'liveCounters.distinctRegions': count });
      }
    } catch (err) {
      logger.warn({ err: (err as Error).message }, 'breadth live counter update failed');
    }
  }
}

export async function countOpenPolls(): Promise<number> {
  return Poll.countDocuments({ status: 'open' });
}

/** Open polls ending within N hours (reminder engine, §7.7). */
export async function pollsClosingWithin(hours: number): Promise<PollDoc[]> {
  return Poll.find({
    status: 'open',
    endsAt: { $gt: new Date(), $lte: new Date(Date.now() + hours * 3_600_000) },
  });
}

export async function votedUserIds(pollId: string): Promise<Set<string>> {
  const ids = (await Vote.distinct('userId', { pollId: new Types.ObjectId(pollId) })) as Types.ObjectId[];
  return new Set(ids.map((id) => id.toString()));
}

/**
 * "Polls closing this week" (§9 /me): open polls ending within N days that the
 * viewer can actually vote in — national always; location-scoped only when the
 * user's declared ancestry intersects the poll's electorate.
 */
export async function closingSoonForUser(userId: string | null, days: number) {
  const polls = await Poll.find({
    status: 'open',
    endsAt: { $gt: new Date(), $lte: new Date(Date.now() + days * 86_400_000) },
  })
    .sort({ endsAt: 1 })
    .limit(30);

  let chainIds: Set<string> | null = null;
  if (userId) {
    const user = await findUserById(userId).catch(() => null);
    if (user?.location) {
      const unit = await getUnit(user.location.geoUnitId.toString()).catch(() => null);
      if (unit) chainIds = new Set((await ancestryOf(unit)).map((u) => u.id as string));
    }
  }

  const visible = polls.filter((poll) => {
    if (poll.eligibility.geoUnitIds.length === 0) return true; // national
    if (!chainIds) return false;
    return poll.eligibility.geoUnitIds.some((id) => chainIds!.has(id.toString()));
  });
  return Promise.all(
    visible.map(async (poll) => {
      const issue = await getIssueById(poll.issueId.toString()).catch(() => null);
      return {
        ...(await toPublicPoll(poll)),
        issue: issue ? { slug: issue.slug, title: issue.title } : null,
      };
    }),
  );
}

/**
 * §7.4: moderators may void a poll with a mandatory reason. Status flips to
 * `voided`; participants take the §7.5 credibility penalty (handled by the
 * moderation module which calls this).
 */
export async function voidPoll(pollId: string, reason: string): Promise<PollDoc> {
  const poll = await getPollById(pollId);
  if (!['scheduled', 'open'].includes(poll.status)) {
    throw new AppError(409, 'POLL_NOT_VOIDABLE', `Only scheduled/open polls can be voided (this one is ${poll.status})`);
  }
  poll.status = 'voided';
  poll.voidReason = reason;
  await poll.save();
  return poll;
}

/** §10 admin analytics: participation + national breadth distribution. */
export async function pollStats() {
  const [open, closedPolls] = await Promise.all([
    Poll.countDocuments({ status: 'open' }),
    Poll.find({ status: 'closed' }).select('scope resultsSnapshot'),
  ]);
  let totalVotes = 0;
  let quorumMet = 0;
  const breadthDistribution: Record<string, number> = {};
  for (const poll of closedPolls) {
    const snap = poll.resultsSnapshot;
    if (!snap) continue;
    totalVotes += snap.totalVotes;
    if (snap.quorumMet) quorumMet += 1;
    if (poll.scope === 'national' && snap.distinctRegions !== null) {
      const bucket = snap.distinctRegions >= 10 ? '10+' : String(snap.distinctRegions);
      breadthDistribution[bucket] = (breadthDistribution[bucket] ?? 0) + 1;
    }
  }
  return {
    openPolls: open,
    closedPolls: closedPolls.length,
    avgVotesPerClosedPoll: closedPolls.length ? Math.round(totalVotes / closedPolls.length) : 0,
    quorumMetRate: closedPolls.length ? Number((quorumMet / closedPolls.length).toFixed(3)) : null,
    nationalBreadthDistribution: breadthDistribution,
  };
}

// ── Integrity-scan aggregates (§7.4 — consumed by the moderation module; no
// row-level data leaves this module, only shares/counts) ─────────────────────

export async function openPollsForScan(): Promise<
  Array<{ id: string; issueId: string; scope: PollDoc['scope']; totalVotes: number }>
> {
  const polls = await Poll.find({ status: 'open' }).limit(200);
  return polls.map((p) => ({
    id: p.id as string,
    issueId: p.issueId.toString(),
    scope: p.scope,
    totalVotes: p.liveCounters.totalVotes,
  }));
}

export async function votesSince(pollId: string, since: Date): Promise<number> {
  return Vote.countDocuments({ pollId: new Types.ObjectId(pollId), castAt: { $gte: since } });
}

/** Share of votes from the single most common ipHash (0–1). */
export async function topIpShare(pollId: string): Promise<number> {
  const poll = await getPollById(pollId);
  const total = poll.liveCounters.totalVotes;
  if (total === 0) return 0;
  const top = await Vote.aggregate<{ n: number }>([
    { $match: { pollId: poll._id } },
    { $group: { _id: '$integrity.ipHash', n: { $sum: 1 } } },
    { $sort: { n: -1 } },
    { $limit: 1 },
  ]);
  return top[0] ? top[0].n / total : 0;
}

/** Located-voter count + top single-region share (0–1) among located voters. */
export async function topRegionShare(pollId: string): Promise<{ located: number; share: number }> {
  const match = { pollId: new Types.ObjectId(pollId), 'locationAtCast.geoUnitId': { $ne: null } };
  const located = await Vote.countDocuments(match);
  if (located === 0) return { located: 0, share: 0 };
  const top = await Vote.aggregate<{ n: number }>([
    { $match: match },
    { $group: { _id: '$locationAtCast.geoUnitId', n: { $sum: 1 } } },
    { $sort: { n: -1 } },
    { $limit: 1 },
  ]);
  return { located, share: top[0] ? top[0].n / located : 0 };
}

/** §6: the caller's own choice — the single §8.3 exception. */
export async function getMyVote(pollId: string, userId: string) {
  const vote = await Vote.findOne({ pollId: new Types.ObjectId(pollId), userId: new Types.ObjectId(userId) });
  return vote ? { choice: vote.choice, castAt: vote.castAt } : null;
}
