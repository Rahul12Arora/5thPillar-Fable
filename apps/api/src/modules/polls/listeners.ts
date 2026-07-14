import { DEFAULT_CONFIRMATIONS_TO_AUTO_POLL } from '@fifth-pillar/shared';
import { eventBus } from '../../lib/event-bus.js';
import { logger } from '../../lib/logger.js';
import { getIssueById } from '../issues/service.js';
import { Poll } from './model.js';
import { createPoll } from './service.js';

let registered = false;

/** §7.1: auto-open a severity poll at M confirmations (default 50). */
export function registerPollListeners(): void {
  if (registered) return;
  registered = true;

  eventBus.on('issue.confirmation_milestone', async (e) => {
    if (e.count < DEFAULT_CONFIRMATIONS_TO_AUTO_POLL) return;
    const issue = await getIssueById(e.issueId).catch(() => null);
    if (!issue || !['COMMUNITY_VERIFIED', 'CONSENSUS_BUILDING'].includes(issue.status)) return;
    const existing = await Poll.exists({ issueId: issue._id, status: { $in: ['scheduled', 'open'] } });
    if (existing) return;

    await createPoll(
      e.issueId,
      null,
      {
        type: 'severity_scale',
        question: `How severe is this issue: “${issue.title}”?`,
      },
      'auto_confirmation_threshold',
    ).catch((err) => logger.error({ err, issueId: e.issueId }, 'auto poll creation failed'));
  });
}
