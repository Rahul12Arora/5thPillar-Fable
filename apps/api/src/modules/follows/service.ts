import { Types } from 'mongoose';
import { eventBus } from '../../lib/event-bus.js';
import { Follow } from './model.js';

export async function followIssue(userId: string, issueId: string): Promise<{ following: true }> {
  try {
    await Follow.create({ userId: new Types.ObjectId(userId), issueId: new Types.ObjectId(issueId) });
    await eventBus.emit('follow.changed', { issueId, delta: 1 });
  } catch (err) {
    if ((err as { code?: number }).code !== 11000) throw err; // already following = fine
  }
  return { following: true };
}

export async function unfollowIssue(userId: string, issueId: string): Promise<{ following: false }> {
  const res = await Follow.deleteOne({
    userId: new Types.ObjectId(userId),
    issueId: new Types.ObjectId(issueId),
  });
  if (res.deletedCount === 1) await eventBus.emit('follow.changed', { issueId, delta: -1 });
  return { following: false };
}

export async function followedIssueIds(userId: string): Promise<string[]> {
  const docs = await Follow.find({ userId: new Types.ObjectId(userId) }).sort({ createdAt: -1 }).limit(500);
  return docs.map((d) => d.issueId.toString());
}

/** Merge support (§7.2): move follows to the winning issue, dedup-safe. */
export async function repointFollows(fromIssueId: string, intoIssueId: string): Promise<number> {
  const docs = await Follow.find({ issueId: new Types.ObjectId(fromIssueId) });
  for (const doc of docs) {
    doc.issueId = new Types.ObjectId(intoIssueId);
    await doc.save().catch(async (err: { code?: number }) => {
      if (err.code === 11000) await Follow.deleteOne({ _id: doc._id }); // already follows the winner
      else throw err;
    });
  }
  return Follow.countDocuments({ issueId: new Types.ObjectId(intoIssueId) });
}

/**
 * Paged follower ids honoring the per-follow notif pref — fan-out consumer
 * (§7.7: chunked, never a full scan on the request path).
 */
export async function followerPage(
  issueId: string,
  pref: 'timeline' | 'polls' | 'digest',
  afterId: string | null,
  limit: number,
): Promise<{ userIds: string[]; lastId: string | null }> {
  const filter: Record<string, unknown> = {
    issueId: new Types.ObjectId(issueId),
    [`notif.${pref}`]: true,
  };
  if (afterId) filter._id = { $gt: new Types.ObjectId(afterId) };
  const docs = await Follow.find(filter).sort({ _id: 1 }).limit(limit);
  return {
    userIds: docs.map((d) => d.userId.toString()),
    lastId: docs.length === limit ? (docs.at(-1)!.id as string) : null,
  };
}
