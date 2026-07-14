import { eventBus } from '../../lib/event-bus.js';
import { Issue } from './model.js';

let registered = false;

/** Denormalized counters (§4): updated via events, never scan-on-request. */
export function registerIssueListeners(): void {
  if (registered) return;
  registered = true;

  eventBus.on('media.processed', async (e) => {
    if (!e.issueId) return;
    await Issue.updateOne({ _id: e.issueId }, { $inc: { 'counters.evidenceCount': 1 } });
  });

  eventBus.on('comment.created', async (e) => {
    await Issue.updateOne({ _id: e.issueId }, { $inc: { 'counters.comments': 1 } });
  });

  eventBus.on('follow.changed', async (e) => {
    await Issue.updateOne({ _id: e.issueId }, { $inc: { 'counters.followers': e.delta } });
  });

  // §5.5: officialResponseAt drives the reminder engine's silence clock.
  eventBus.on('issue.official_response', async (e) => {
    await Issue.updateOne({ _id: e.issueId }, { officialResponseAt: new Date() });
  });
}
