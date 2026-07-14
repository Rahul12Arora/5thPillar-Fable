import { STATUS_LABELS_INTERNAL } from './copy.js';
import { eventBus } from '../../lib/event-bus.js';
import { enqueue, registerProcessor } from '../../lib/queue.js';
import { followerPage } from '../follows/service.js';
import { getIssueById } from '../issues/service.js';
import { notifyUsers } from './service.js';

let registered = false;

/**
 * §7.7 fan-out: domain events → chunked BullMQ jobs → follower notifications.
 * NEVER synchronous full fan-out on the request path — national issues can
 * have very large follower sets.
 */
export function registerNotificationListeners(): void {
  if (registered) return;
  registered = true;

  registerProcessor('notifications.fanout', async (job) => {
    let afterId: string | null = null;
    do {
      const page = (await followerPage(job.issueId, job.pref, afterId, 500)) as {
        userIds: string[];
        lastId: string | null;
      };
      if (page.userIds.length > 0) {
        await notifyUsers(page.userIds, {
          type: job.type,
          title: job.title,
          body: job.body,
          link: job.link,
        });
      }
      afterId = page.lastId;
    } while (afterId);
  });

  eventBus.on('issue.status_changed', async (e) => {
    const issue = await getIssueById(e.issueId).catch(() => null);
    if (!issue) return;
    await enqueue('notifications.fanout', {
      issueId: e.issueId,
      pref: 'timeline',
      type: 'issue_status',
      title: `“${issue.title}” is now ${STATUS_LABELS_INTERNAL[e.to] ?? e.to}`,
      body: e.reason ?? '',
      link: `/issues/${issue.slug}`,
    });
  });

  eventBus.on('poll.opened', async (e) => {
    const issue = await getIssueById(e.issueId).catch(() => null);
    if (!issue) return;
    await enqueue('notifications.fanout', {
      issueId: e.issueId,
      pref: 'polls',
      type: 'poll_opened',
      title: `Poll opened on “${issue.title}”`,
      body: e.question,
      link: `/issues/${issue.slug}/polls/${e.pollId}`,
    });
  });

  eventBus.on('poll.result', async (e) => {
    const issue = await getIssueById(e.issueId).catch(() => null);
    if (!issue) return;
    await enqueue('notifications.fanout', {
      issueId: e.issueId,
      pref: 'polls',
      type: 'poll_result',
      title: `Results published for “${issue.title}”`,
      body: `${e.totalVotes} votes · quorum ${e.quorumMet ? 'met' : 'not met'}`,
      link: `/issues/${issue.slug}/polls/${e.pollId}`,
    });
  });

  eventBus.on('issue.official_response', async (e) => {
    const issue = await getIssueById(e.issueId).catch(() => null);
    if (!issue) return;
    await enqueue('notifications.fanout', {
      issueId: e.issueId,
      pref: 'timeline',
      type: 'official_response',
      title: `Official response logged on “${issue.title}”`,
      body: e.summary.slice(0, 200),
      link: `/issues/${issue.slug}`,
    });
  });

  eventBus.on('issue.escalation_due', async (e) => {
    const issue = await getIssueById(e.issueId).catch(() => null);
    if (!issue) return;
    await enqueue('notifications.fanout', {
      issueId: e.issueId,
      pref: 'timeline',
      type: 'escalation',
      title: `Day ${e.day}: still no official response on “${issue.title}”`,
      body: e.authority ? `No response recorded from ${e.authority}.` : '',
      link: `/issues/${issue.slug}`,
    });
  });
}
