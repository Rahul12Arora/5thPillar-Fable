import { Types } from 'mongoose';
import type { IssueStatus } from '@fifth-pillar/shared';
import { AppError } from '../../middleware/error.js';
import { eventBus } from '../../lib/event-bus.js';
import { getIssueById, recountEngagement, toPublicIssue } from '../issues/service.js';
import { DuplicateCandidate } from '../issues/model.js';
import { transitionIssue } from '../issues/state-machine.js';
import { repointConfirmations } from '../issues/service.js';
import { repointFollows } from '../follows/service.js';
import { getMediaOwner, rejectMedia, repointMedia, reviewMedia, toPublicMedia, listMediaByStatus } from '../media/service.js';
import { getCommentAuthor, hideComment } from '../comments/service.js';
import { adjustCredibility, publicMiniByIds } from '../users/service.js';
import { getPollById, voidPoll, votedUserIds } from '../polls/service.js';
import { Flag, audit, type FlagDoc, type FlagReason } from './model.js';

// ── Flags (§5.15) ────────────────────────────────────────────────────────────

export async function createFlag(
  reporterId: string,
  input: { targetType: 'issue' | 'comment' | 'media' | 'user'; targetId: string; reason: FlagReason; note?: string },
): Promise<FlagDoc> {
  try {
    return await Flag.create({
      targetType: input.targetType,
      targetId: new Types.ObjectId(input.targetId),
      reporterId: new Types.ObjectId(reporterId),
      reason: input.reason,
      note: input.note ?? null,
    });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) {
      throw new AppError(409, 'ALREADY_FLAGGED', 'You have already reported this');
    }
    throw err;
  }
}

export async function listFlags(status: 'open' | 'upheld' | 'dismissed', limit: number) {
  const flags = await Flag.find({ status }).sort({ createdAt: 1 }).limit(limit);
  const reporters = await publicMiniByIds(flags.map((f) => f.reporterId.toString()));
  return flags.map((f) => ({
    id: f.id as string,
    targetType: f.targetType,
    targetId: f.targetId.toString(),
    reason: f.reason,
    note: f.note,
    status: f.status,
    reporter: reporters.get(f.reporterId.toString()) ?? null,
    createdAt: f.createdAt,
  }));
}

/**
 * §10: uphold applies the content action (hide comment / reject media) and
 * the §7.5 −15 credibility penalty on the content owner. Everything audited.
 */
export async function resolveFlag(
  flagId: string,
  moderatorId: string,
  outcome: 'upheld' | 'dismissed',
  note: string | null,
): Promise<void> {
  const flag = Types.ObjectId.isValid(flagId) ? await Flag.findById(flagId) : null;
  if (!flag) throw new AppError(404, 'FLAG_NOT_FOUND', 'Flag not found');
  if (flag.status !== 'open') throw new AppError(409, 'ALREADY_RESOLVED', `Flag is already ${flag.status}`);

  flag.status = outcome;
  flag.resolvedBy = new Types.ObjectId(moderatorId);
  flag.resolvedAt = new Date();
  await flag.save();

  if (outcome === 'upheld') {
    const targetId = flag.targetId.toString();
    let ownerId: string | null = null;
    if (flag.targetType === 'comment') {
      await hideComment(targetId);
      ownerId = await getCommentAuthor(targetId);
    } else if (flag.targetType === 'media') {
      await rejectMedia(targetId, `Flag upheld: ${flag.reason}`);
      ownerId = await getMediaOwner(targetId);
    } else if (flag.targetType === 'issue') {
      ownerId = (await getIssueById(targetId).catch(() => null))?.createdBy.toString() ?? null;
    } else {
      ownerId = targetId; // user flag
    }
    if (ownerId) await adjustCredibility(ownerId, -15); // §7.5
  }

  await audit({
    actorId: moderatorId,
    action: `flag_${outcome}`,
    targetType: flag.targetType,
    targetId: flag.targetId.toString(),
    reason: note ?? flag.reason,
  });
}

// ── Duplicate queue + merge (§7.2) ───────────────────────────────────────────

export async function listDuplicates(limit: number) {
  const candidates = await DuplicateCandidate.find({ status: 'pending' }).sort({ createdAt: 1 }).limit(limit);
  const out = [];
  for (const c of candidates) {
    const [issue, candidate] = await Promise.all([
      getIssueById(c.issueId.toString()).catch(() => null),
      getIssueById(c.candidateIssueId.toString()).catch(() => null),
    ]);
    if (!issue || !candidate) continue;
    out.push({
      id: c.id as string,
      score: c.score,
      signals: c.signals,
      issue: await toPublicIssue(issue),
      candidate: await toPublicIssue(candidate),
    });
  }
  return out;
}

/** Losing issue → MERGED; engagement re-pointed; ISSUE_MERGED on both timelines. */
export async function mergeDuplicate(candidateRowId: string, moderatorId: string): Promise<void> {
  const row = Types.ObjectId.isValid(candidateRowId) ? await DuplicateCandidate.findById(candidateRowId) : null;
  if (!row) throw new AppError(404, 'DUPLICATE_NOT_FOUND', 'Duplicate candidate not found');
  if (row.status !== 'pending') throw new AppError(409, 'ALREADY_RESOLVED', `Row is already ${row.status}`);

  const losing = await getIssueById(row.issueId.toString());
  const winning = await getIssueById(row.candidateIssueId.toString());
  if (['MERGED', 'REJECTED', 'ARCHIVED'].includes(winning.status)) {
    throw new AppError(409, 'WINNER_NOT_ACTIVE', 'Cannot merge into a closed issue');
  }

  losing.mergedIntoIssueId = winning._id;
  await losing.save();
  await transitionIssue(losing, 'MERGED', { type: 'moderator', id: moderatorId }, `Merged into “${winning.title}”`);

  // Re-point engagement (§7.2 background job — inline here, queued in prod via events later).
  await repointConfirmations(losing.id as string, winning.id as string);
  const followers = await repointFollows(losing.id as string, winning.id as string);
  const evidence = await repointMedia(losing.id as string, winning.id as string);
  await recountEngagement(winning.id as string, { followers, evidence });

  row.status = 'merged';
  row.resolvedBy = new Types.ObjectId(moderatorId);
  await row.save();

  await eventBus.emit('issue.merged', {
    fromIssueId: losing.id as string,
    intoIssueId: winning.id as string,
    actorId: moderatorId,
  });
  await audit({
    actorId: moderatorId,
    action: 'duplicate_merged',
    targetType: 'issue',
    targetId: losing.id as string,
    metadata: { into: winning.id as string },
  });
}

export async function dismissDuplicate(candidateRowId: string, moderatorId: string): Promise<void> {
  const row = Types.ObjectId.isValid(candidateRowId) ? await DuplicateCandidate.findById(candidateRowId) : null;
  if (!row) throw new AppError(404, 'DUPLICATE_NOT_FOUND', 'Duplicate candidate not found');
  if (row.status !== 'pending') throw new AppError(409, 'ALREADY_RESOLVED', `Row is already ${row.status}`);
  row.status = 'dismissed';
  row.resolvedBy = new Types.ObjectId(moderatorId);
  await row.save();
  await audit({ actorId: moderatorId, action: 'duplicate_dismissed', targetType: 'issue', targetId: row.issueId.toString() });
}

// ── Issue status + timeline authoring (§6 /mod/issues) ──────────────────────

export async function moderatorTransition(
  issueId: string,
  moderatorId: string,
  to: IssueStatus,
  reason: string | null,
): Promise<void> {
  const issue = await getIssueById(issueId);
  await transitionIssue(issue, to, { type: 'moderator', id: moderatorId }, reason);
  await audit({ actorId: moderatorId, action: 'status_transition', targetType: 'issue', targetId: issueId, reason, metadata: { to } });
}

export async function authorTimelineEntry(
  issueId: string,
  moderatorId: string,
  input:
    | { type: 'OFFICIAL_RESPONSE_LOGGED'; summary: string; authority?: string; sourceUrl?: string }
    | { type: 'MODERATOR_NOTE'; note: string },
): Promise<void> {
  await getIssueById(issueId); // 404 guard
  if (input.type === 'OFFICIAL_RESPONSE_LOGGED') {
    await eventBus.emit('issue.official_response', {
      issueId,
      summary: input.summary,
      authority: input.authority ?? null,
      sourceUrl: input.sourceUrl ?? null,
      actorId: moderatorId,
    });
  } else {
    await eventBus.emit('issue.moderator_note', { issueId, note: input.note, actorId: moderatorId });
  }
  await audit({ actorId: moderatorId, action: `timeline_${input.type.toLowerCase()}`, targetType: 'issue', targetId: issueId });
}

// ── Media + L2 review (§6) ───────────────────────────────────────────────────

export async function listMediaQueue(limit: number) {
  const docs = await listMediaByStatus('pending', limit);
  const out = [];
  for (const media of docs) {
    const issue = media.issueId ? await getIssueById(media.issueId.toString()).catch(() => null) : null;
    out.push({
      ...toPublicMedia(media),
      issue: issue ? { title: issue.title, slug: issue.slug } : null,
    });
  }
  return out;
}

export async function moderatorReviewMedia(
  mediaId: string,
  moderatorId: string,
  approve: boolean,
  rejectionReason: string | null,
): Promise<void> {
  const media = await reviewMedia(mediaId, approve, rejectionReason);
  // §7.5: +3 for approved evidence taken inside the issue's scope.
  if (approve && media.geoMatch === 'inside_scope') {
    await adjustCredibility(media.ownerId.toString(), 3);
  }
  await audit({
    actorId: moderatorId,
    action: approve ? 'media_approved' : 'media_rejected',
    targetType: 'media',
    targetId: mediaId,
    reason: rejectionReason,
  });
}

// ── Poll voiding (§7.4) ──────────────────────────────────────────────────────

export async function moderatorVoidPoll(pollId: string, moderatorId: string, reason: string): Promise<void> {
  const poll = await getPollById(pollId);
  const voters = await votedUserIds(pollId);
  await voidPoll(pollId, reason);

  // Mandatory reason → public timeline (§7.4).
  await eventBus.emit('issue.moderator_note', {
    issueId: poll.issueId.toString(),
    note: `Poll voided: ${reason}`,
    actorId: moderatorId,
  });
  // §7.5: −30 for participation in a voided poll.
  for (const voterId of voters) {
    await adjustCredibility(voterId, -30);
  }
  await audit({
    actorId: moderatorId,
    action: 'poll_voided',
    targetType: 'poll',
    targetId: pollId,
    reason,
    metadata: { voters: voters.size },
  });
}
