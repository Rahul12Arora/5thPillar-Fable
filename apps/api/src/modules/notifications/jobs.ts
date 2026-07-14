import { ESCALATION_MILESTONE_DAYS } from '@fifth-pillar/shared';
import { eventBus } from '../../lib/event-bus.js';
import { registerProcessor } from '../../lib/queue.js';
import { logger } from '../../lib/logger.js';
import { descendantUnitIds } from '../geo/service.js';
import { getIssueById, issuesForEscalationScan } from '../issues/service.js';
import { pollsClosingWithin, votedUserIds } from '../polls/service.js';
import { eligibleVoterIds } from '../users/service.js';
import { claimMark } from './model.js';
import { notifyUsers } from './service.js';

const DAY_MS = 86_400_000;

/**
 * §7.7 poll deadline reminders: T-48h and T-6h to eligible users who haven't
 * voted. Idempotent per (poll, milestone) via reminder marks.
 */
export async function runPollDeadlineReminders(): Promise<number> {
  const polls = await pollsClosingWithin(48);
  let sent = 0;

  for (const poll of polls) {
    const hoursLeft = (poll.endsAt.getTime() - Date.now()) / 3_600_000;
    const milestone = hoursLeft <= 6 ? '6h' : '48h';
    if (!(await claimMark(`polldeadline:${poll.id}:${milestone}`))) continue;

    // Recipients: national → all L1+; location → declared inside the electorate.
    let unitIds: string[] | undefined;
    if (poll.eligibility.geoUnitIds.length > 0) {
      unitIds = [];
      for (const id of poll.eligibility.geoUnitIds) {
        unitIds.push(...(await descendantUnitIds(id.toString())));
      }
    }
    const eligible = await eligibleVoterIds(unitIds);
    const voted = await votedUserIds(poll.id as string);
    const pending = eligible.filter((id) => !voted.has(id));
    if (pending.length === 0) continue;

    const issue = await getIssueById(poll.issueId.toString()).catch(() => null);
    sent += await notifyUsers(pending, {
      type: 'poll_deadline',
      title: `${milestone === '6h' ? 'Final hours' : 'Two days left'}: “${poll.question}”`,
      body: 'You have not voted yet. Your vote is secret; the distribution stays hidden until close.',
      link: issue ? `/issues/${issue.slug}/polls/${poll.id}` : `/issues`,
    });
  }
  if (sent > 0) logger.info({ sent }, 'poll deadline reminders sent');
  return sent;
}

/**
 * §7.7 escalation reminders — the retention engine. Scans qualifying issues
 * whose silence age crosses 30/60/90/180 days, emits the timeline event
 * (single writer via bus) + follower fan-out. Idempotent per (issue, day).
 */
export async function runEscalationReminders(): Promise<number> {
  const issues = await issuesForEscalationScan();
  let emitted = 0;

  for (const issue of issues) {
    const anchor = issue.officialResponseAt ?? issue.firstReportedAt;
    const age = Math.floor((Date.now() - anchor.getTime()) / DAY_MS);
    for (const day of ESCALATION_MILESTONE_DAYS) {
      if (age < day) continue;
      if (!(await claimMark(`escalation:${issue.id}:${day}`))) continue;
      await eventBus.emit('issue.escalation_due', {
        issueId: issue.id as string,
        day,
        authority: issue.accountableAuthority,
      });
      emitted += 1;
    }
  }
  if (emitted > 0) logger.info({ emitted }, 'escalation reminders emitted');
  return emitted;
}

export function registerReminderJobs(): void {
  registerProcessor('reminders.poll_deadlines', async () => {
    await runPollDeadlineReminders();
  });
  registerProcessor('reminders.escalations', async () => {
    await runEscalationReminders();
  });
}
