import { eventBus } from '../../lib/event-bus.js';
import { appendEvent } from './service.js';

let registered = false;

/** Subscribes the timeline (single writer, §7.6) to domain events. */
export function registerTimelineListeners(): void {
  if (registered) return;
  registered = true;

  eventBus.on('issue.reported', async (e) => {
    await appendEvent({
      issueId: e.issueId,
      eventType: 'ISSUE_REPORTED',
      actorType: 'user',
      actorId: e.actorId,
      payload: {
        title: e.title,
        scope: e.scope,
        categoryKey: e.categoryKey,
        locationName: e.locationName,
      },
    });
  });

  eventBus.on('issue.status_changed', async (e) => {
    await appendEvent({
      issueId: e.issueId,
      eventType: 'STATUS_CHANGED',
      actorType: e.actorType,
      actorId: e.actorId,
      payload: { from: e.from, to: e.to, reason: e.reason },
    });
  });

  eventBus.on('issue.confirmation_milestone', async (e) => {
    await appendEvent({
      issueId: e.issueId,
      eventType: 'CONFIRMATION_MILESTONE',
      actorType: 'system',
      payload: { count: e.count },
    });
  });

  eventBus.on('media.processed', async (e) => {
    if (!e.issueId) return;
    await appendEvent({
      issueId: e.issueId,
      eventType: 'EVIDENCE_ADDED',
      actorType: 'user',
      actorId: e.ownerId,
      payload: { mediaId: e.mediaId, kind: e.kind, geoMatch: e.geoMatch },
    });
  });

  eventBus.on('poll.opened', async (e) => {
    await appendEvent({
      issueId: e.issueId,
      eventType: 'POLL_OPENED',
      actorType: e.actorId ? 'moderator' : 'system',
      actorId: e.actorId,
      payload: { pollId: e.pollId, type: e.type, question: e.question, endsAt: e.endsAt },
    });
  });

  eventBus.on('poll.closed', async (e) => {
    await appendEvent({
      issueId: e.issueId,
      eventType: 'POLL_CLOSED',
      actorType: 'system',
      payload: { pollId: e.pollId },
    });
  });

  // §7.2: ISSUE_MERGED lands on BOTH timelines.
  eventBus.on('issue.merged', async (e) => {
    const payload = { fromIssueId: e.fromIssueId, intoIssueId: e.intoIssueId };
    await appendEvent({ issueId: e.fromIssueId, eventType: 'ISSUE_MERGED', actorType: 'moderator', actorId: e.actorId, payload });
    await appendEvent({ issueId: e.intoIssueId, eventType: 'ISSUE_MERGED', actorType: 'moderator', actorId: e.actorId, payload });
  });

  // §6 timeline authoring.
  eventBus.on('issue.official_response', async (e) => {
    await appendEvent({
      issueId: e.issueId,
      eventType: 'OFFICIAL_RESPONSE_LOGGED',
      actorType: 'moderator',
      actorId: e.actorId,
      payload: { summary: e.summary, authority: e.authority, sourceUrl: e.sourceUrl },
    });
  });

  eventBus.on('issue.moderator_note', async (e) => {
    await appendEvent({
      issueId: e.issueId,
      eventType: 'MODERATOR_NOTE',
      actorType: 'moderator',
      actorId: e.actorId,
      payload: { note: e.note },
    });
  });

  // §7.7: "Day N — no official response" milestones are public record too.
  eventBus.on('issue.escalation_due', async (e) => {
    await appendEvent({
      issueId: e.issueId,
      eventType: 'ESCALATION_REMINDER',
      actorType: 'system',
      payload: { day: e.day, authority: e.authority },
    });
  });

  // §3 Decision 4: the full snapshot lands on the public timeline at close.
  eventBus.on('poll.result', async (e) => {
    await appendEvent({
      issueId: e.issueId,
      eventType: 'POLL_RESULT',
      actorType: 'system',
      payload: {
        pollId: e.pollId,
        distribution: e.distribution,
        totalVotes: e.totalVotes,
        verifiedVotes: e.verifiedVotes,
        distinctRegions: e.distinctRegions,
        quorumMet: e.quorumMet,
      },
    });
  });
}
