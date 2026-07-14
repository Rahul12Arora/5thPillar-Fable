import { registerProcessor } from '../../lib/queue.js';
import { sendMail } from '../../lib/mailer.js';
import { logger } from '../../lib/logger.js';
import { trendingIssues } from '../issues/trending.js';
import { getIssueById, toPublicIssue } from '../issues/service.js';
import { digestRecipients } from '../users/service.js';
import { Notification } from './model.js';
import { Types } from 'mongoose';

const WEB_URL = process.env.WEB_ORIGIN ?? 'http://localhost:3000';

/**
 * §7.7 digests: followed-issue activity + top issues in the user's location
 * (if set) + top national issues. Email behind the provider abstraction
 * (Mailhog locally).
 */
export async function runDigest(pref: 'daily' | 'weekly'): Promise<number> {
  const recipients = await digestRecipients(pref);
  if (recipients.length === 0) return 0;

  const nationalIds = await trendingIssues('national', 3);
  const nationalLines: string[] = [];
  for (const id of nationalIds) {
    const issue = await getIssueById(id).catch(() => null);
    if (issue) {
      const pub = await toPublicIssue(issue);
      nationalLines.push(`• ${pub.title} (${pub.counters.confirmations} confirmations) — ${WEB_URL}/issues/${pub.slug}`);
    }
  }

  let sent = 0;
  for (const recipient of recipients) {
    const localLines: string[] = [];
    if (recipient.locationGeoUnitId) {
      const localIds = await trendingIssues(`geo:${recipient.locationGeoUnitId}`, 3);
      for (const id of localIds) {
        const issue = await getIssueById(id).catch(() => null);
        if (issue) {
          const pub = await toPublicIssue(issue);
          localLines.push(`• ${pub.title} — ${WEB_URL}/issues/${pub.slug}`);
        }
      }
    }
    const unread = await Notification.countDocuments({
      userId: new Types.ObjectId(recipient.id),
      readAt: null,
    });

    const sections = [
      unread > 0 ? `You have ${unread} unread updates: ${WEB_URL}/notifications` : null,
      localLines.length > 0 ? `Top issues near you:\n${localLines.join('\n')}` : null,
      nationalLines.length > 0 ? `Top national issues:\n${nationalLines.join('\n')}` : null,
    ].filter(Boolean);
    if (sections.length === 0) continue;

    await sendMail({
      to: recipient.email,
      subject: `Your ${pref} Fifth Pillar digest`,
      text: `${sections.join('\n\n')}\n\n—\nManage email preferences: ${WEB_URL}/me`,
    });
    sent += 1;
  }
  logger.info({ pref, sent }, 'digest run complete');
  return sent;
}

export function registerDigestJobs(): void {
  registerProcessor('digest.daily', async () => {
    await runDigest('daily');
  });
  registerProcessor('digest.weekly', async () => {
    await runDigest('weekly');
  });
}
