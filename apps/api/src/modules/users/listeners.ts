import { eventBus } from '../../lib/event-bus.js';
import { registerProcessor } from '../../lib/queue.js';
import { confirmerIds, getIssueById } from '../issues/service.js';
import { adjustCredibility, purgeDeletedPhones } from './service.js';

let registered = false;

/** §7.5 credibility engine (event-driven) + §8.8 privacy purge job. */
export function registerUserListeners(): void {
  if (registered) return;
  registered = true;

  // +10 to the reporter, +2 to each confirmer, when an issue reaches CV.
  eventBus.on('issue.status_changed', async (e) => {
    if (e.to !== 'COMMUNITY_VERIFIED') return;
    const issue = await getIssueById(e.issueId).catch(() => null);
    if (!issue) return;
    await adjustCredibility(issue.createdBy.toString(), 10);
    for (const confirmerId of await confirmerIds(e.issueId)) {
      await adjustCredibility(confirmerId, 2);
    }
  });

  registerProcessor('privacy.purge', async () => {
    await purgeDeletedPhones();
  });
}
