import { Types } from 'mongoose';
import type { IssueStatus, TimelineActorType } from '@fifth-pillar/shared';
import { AppError } from '../../middleware/error.js';
import { eventBus } from '../../lib/event-bus.js';
import type { IssueDoc } from './model.js';

/**
 * §7.1 issue lifecycle — the transition table is data, not if-chains.
 * MANDATED / REJECTED / MERGED are terminal; any non-terminal state can be
 * archived.
 */
export const ISSUE_TRANSITIONS: Record<IssueStatus, IssueStatus[]> = {
  REPORTED: ['COMMUNITY_VERIFIED', 'REJECTED', 'MERGED', 'ARCHIVED'],
  COMMUNITY_VERIFIED: ['CONSENSUS_BUILDING', 'MERGED', 'ARCHIVED'],
  CONSENSUS_BUILDING: ['MANDATED', 'MERGED', 'ARCHIVED'],
  MANDATED: [],
  REJECTED: [],
  MERGED: [],
  ARCHIVED: [],
};

export async function transitionIssue(
  issue: IssueDoc,
  to: IssueStatus,
  actor: { type: TimelineActorType; id: string | null },
  reason: string | null = null,
): Promise<IssueDoc> {
  const from = issue.status;
  if (!ISSUE_TRANSITIONS[from].includes(to)) {
    throw new AppError(409, 'INVALID_TRANSITION', `Cannot move an issue from ${from} to ${to}`);
  }
  issue.status = to;
  issue.statusHistory.push({
    from,
    to,
    actorId: actor.id ? new Types.ObjectId(actor.id) : null,
    reason,
    at: new Date(),
  });
  await issue.save();
  await eventBus.emit('issue.status_changed', {
    issueId: issue.id as string,
    from,
    to,
    actorType: actor.type,
    actorId: actor.id,
    reason,
  });
  return issue;
}
