import { Types } from 'mongoose';
import type { CommentStance } from '@fifth-pillar/shared';
import { AppError } from '../../middleware/error.js';
import { eventBus } from '../../lib/event-bus.js';
import { getIssueById } from '../issues/service.js';
import { adjustCredibility, findById as findUserById, publicMiniByIds } from '../users/service.js';
import { Comment, CommentVote, type CommentDoc } from './model.js';

const EDIT_WINDOW_MS = 15 * 60 * 1000;

/**
 * Plain-text storage: control characters stripped here, HTML neutralized by
 * escaping at render time (React default). Rich markdown-lite + rehype
 * sanitize allowlist can layer on later without schema changes (§11).
 */
function sanitizeBody(body: string): string {
  const noControl = Array.from(body)
    .filter((ch) => ch === '\n' || ch === '\t' || ch.charCodeAt(0) >= 32)
    .join('');
  return noControl.replace(/\n{3,}/g, '\n\n').trim();
}

export async function createComment(
  issueId: string,
  authorId: string,
  input: { body: string; stance?: CommentStance | null; parentId?: string },
): Promise<CommentDoc> {
  const issue = await getIssueById(issueId);
  if (['MERGED', 'REJECTED'].includes(issue.status)) {
    throw new AppError(409, 'ISSUE_NOT_DISCUSSABLE', `Discussion is closed on ${issue.status} issues`);
  }

  let parent: CommentDoc | null = null;
  if (input.parentId) {
    parent = await Comment.findById(input.parentId);
    if (!parent || parent.issueId.toString() !== issueId || parent.deletedAt) {
      throw new AppError(404, 'PARENT_NOT_FOUND', 'Parent comment not found on this issue');
    }
    if (parent.parentId) {
      throw new AppError(400, 'THREAD_TOO_DEEP', 'Replies go one level deep — reply to the top-level comment');
    }
  }

  const body = sanitizeBody(input.body);
  if (body.length < 2) throw new AppError(400, 'BODY_TOO_SHORT', 'Say a little more than that');

  const comment = await Comment.create({
    issueId: issue._id,
    parentId: parent?._id ?? null,
    body,
    stance: input.stance ?? null,
    authorId: new Types.ObjectId(authorId),
  });

  if (parent) await Comment.updateOne({ _id: parent._id }, { $inc: { 'counters.replies': 1 } });
  await eventBus.emit('comment.created', {
    issueId,
    commentId: comment.id as string,
    authorId,
    parentId: parent ? (parent.id as string) : null,
  });
  return comment;
}

export async function toPublicComment(
  doc: CommentDoc,
  authorMap?: Map<string, { handle: string; avatarSeed: string; credibilityLevel: string }>,
) {
  const removed = doc.status === 'removed' || doc.deletedAt !== null;
  const author = authorMap?.get(doc.authorId.toString());
  return {
    id: doc.id as string,
    parentId: doc.parentId ? doc.parentId.toString() : null,
    body: removed ? '[removed]' : doc.body,
    stance: removed ? null : doc.stance,
    author: removed || !author ? null : author,
    counters: doc.counters,
    score: doc.score,
    editedAt: doc.editedAt,
    createdAt: doc.createdAt,
    removed,
  };
}

export async function listComments(
  issueId: string,
  opts: { sort: 'top' | 'new'; parentId?: string; cursor?: string; limit: number },
) {
  const filter: Record<string, unknown> = {
    issueId: new Types.ObjectId(issueId),
    parentId: opts.parentId ? new Types.ObjectId(opts.parentId) : null,
    status: { $ne: 'flagged_hidden' },
  };
  const skip = opts.cursor ? Number(opts.cursor) : 0;
  const docs = await Comment.find(filter)
    .sort(opts.sort === 'top' ? { score: -1, _id: -1 } : { _id: -1 })
    .skip(Number.isFinite(skip) ? skip : 0)
    .limit(opts.limit + 1);

  const page = docs.slice(0, opts.limit);
  const authorMap = await publicMiniByIds(page.map((d) => d.authorId.toString()));
  return {
    comments: await Promise.all(page.map((d) => toPublicComment(d, authorMap))),
    nextCursor: docs.length > opts.limit ? String(skip + opts.limit) : null,
  };
}

export async function editComment(commentId: string, userId: string, body: string): Promise<CommentDoc> {
  const comment = await Comment.findById(commentId);
  if (!comment || comment.deletedAt) throw new AppError(404, 'COMMENT_NOT_FOUND', 'Comment not found');
  if (comment.authorId.toString() !== userId) {
    throw new AppError(403, 'NOT_AUTHOR', 'Only the author can edit a comment');
  }
  if (Date.now() - comment.createdAt.getTime() > EDIT_WINDOW_MS) {
    throw new AppError(403, 'EDIT_WINDOW_CLOSED', 'Comments can be edited for 15 minutes after posting');
  }
  comment.body = sanitizeBody(body);
  comment.editedAt = new Date();
  await comment.save();
  return comment;
}

export async function deleteComment(commentId: string, userId: string): Promise<void> {
  const comment = await Comment.findById(commentId);
  if (!comment || comment.deletedAt) throw new AppError(404, 'COMMENT_NOT_FOUND', 'Comment not found');
  const user = await findUserById(userId);
  const isMod = user.roles.includes('moderator') || user.roles.includes('admin');
  if (comment.authorId.toString() !== userId && !isMod) {
    throw new AppError(403, 'NOT_AUTHOR', 'Only the author or a moderator can remove a comment');
  }
  comment.deletedAt = new Date();
  comment.status = 'removed';
  await comment.save();
}

/** Flag-upheld action (§10, called by moderation). */
export async function hideComment(commentId: string): Promise<CommentDoc | null> {
  return Comment.findByIdAndUpdate(commentId, { status: 'flagged_hidden' }, { new: true });
}

export async function getCommentAuthor(commentId: string): Promise<string | null> {
  const comment = Types.ObjectId.isValid(commentId) ? await Comment.findById(commentId) : null;
  return comment ? comment.authorId.toString() : null;
}

export async function countCommentsByAuthor(userId: string): Promise<number> {
  return Comment.countDocuments({ authorId: new Types.ObjectId(userId), deletedAt: null });
}

/** value 1 / -1 votes; 0 clears. Counters adjusted by delta from prior vote. */
export async function voteComment(
  commentId: string,
  userId: string,
  value: 1 | -1 | 0,
): Promise<{ up: number; down: number; score: number }> {
  const comment = await Comment.findById(commentId);
  if (!comment || comment.deletedAt) throw new AppError(404, 'COMMENT_NOT_FOUND', 'Comment not found');

  const key = { commentId: comment._id, userId: new Types.ObjectId(userId) };
  const existing = await CommentVote.findOne(key);
  const prev = existing?.value ?? 0;
  if (prev === value) {
    return { up: comment.counters.up, down: comment.counters.down, score: comment.score };
  }

  if (value === 0) await CommentVote.deleteOne(key);
  else if (existing) {
    existing.value = value;
    await existing.save();
  } else await CommentVote.create({ ...key, value });

  const inc: Record<string, number> = {
    'counters.up': (value === 1 ? 1 : 0) - (prev === 1 ? 1 : 0),
    'counters.down': (value === -1 ? 1 : 0) - (prev === -1 ? 1 : 0),
    score: value - prev,
  };
  const updated = await Comment.findByIdAndUpdate(comment._id, { $inc: inc }, { new: true });

  // §7.5: +1 to the author the first time a comment reaches net +5.
  if (updated!.score >= 5 && !updated!.credibilityAwardedAt) {
    const claimed = await Comment.findOneAndUpdate(
      { _id: comment._id, credibilityAwardedAt: null },
      { credibilityAwardedAt: new Date() },
    );
    if (claimed) await adjustCredibility(updated!.authorId.toString(), 1);
  }

  return { up: updated!.counters.up, down: updated!.counters.down, score: updated!.score };
}
