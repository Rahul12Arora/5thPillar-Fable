import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Types } from 'mongoose';
import type { Express } from 'express';
import { startTestDb, stopTestDb } from '../../test/db.js';
import { createTestUser, seedGeoFixture, type GeoFixture } from '../../test/fixtures.js';
import { seedCategories } from '../../scripts/seed-demo.js';
import { createApp } from '../../app.js';
import { sentMail } from '../../lib/mailer.js';
import { Category, Issue } from '../issues/model.js';
import { createIssue } from '../issues/service.js';
import { transitionIssue } from '../issues/state-machine.js';
import { recomputeTrending, trendingIssues } from '../issues/trending.js';
import { createPoll } from '../polls/service.js';
import { TimelineEvent } from '../timeline/model.js';
import { User } from '../users/model.js';
import { Notification } from './model.js';
import { runEscalationReminders, runPollDeadlineReminders } from './jobs.js';
import { runDigest } from './digests.js';

let app: Express;
let geo: GeoFixture;
let categoryId: string;
const YESTERDAY = new Date(Date.now() - 86_400_000);

beforeAll(async () => {
  await startTestDb();
  app = createApp();
  geo = await seedGeoFixture();
  await seedCategories();
  categoryId = (await Category.findOne({ key: 'sanitation' }))!.id as string;
});
afterAll(stopTestDb);

let n = 0;
async function makeIssue(title: string) {
  const { user } = await createTestUser({ credibilityLevel: 'veteran' });
  const created = await createIssue(user.id as string, {
    title: `${title} ${++n}`,
    description: 'A long enough description for engagement test fixtures to pass validation.',
    categoryId,
    force: true,
    location: { geoUnitId: geo.wardId.toString() },
  });
  if (!created.created) throw new Error('fixture collision');
  return created.issue;
}

describe('follows (§5.12)', () => {
  it('follow/unfollow adjusts issue counters and is idempotent', async () => {
    const issue = await makeIssue('Overflowing bins near the park entrance');
    const { token } = await createTestUser();

    await request(app).post(`/api/v1/issues/${issue.id}/follow`).set('Authorization', `Bearer ${token}`).expect(201);
    await request(app).post(`/api/v1/issues/${issue.id}/follow`).set('Authorization', `Bearer ${token}`).expect(201);
    expect((await Issue.findById(issue.id))!.counters.followers).toBe(1); // duplicate is a no-op

    const follows = await request(app).get('/api/v1/users/me/follows').set('Authorization', `Bearer ${token}`);
    expect(follows.body.issueIds).toContain(issue.id as string);

    await request(app).delete(`/api/v1/issues/${issue.id}/follow`).set('Authorization', `Bearer ${token}`).expect(200);
    expect((await Issue.findById(issue.id))!.counters.followers).toBe(0);
  });
});

describe('notification fan-out (§7.7)', () => {
  it('followers get notified on status changes; mark-read works', async () => {
    const issue = await makeIssue('Leaking sewage line behind the school');
    const { user, token } = await createTestUser();
    await request(app).post(`/api/v1/issues/${issue.id}/follow`).set('Authorization', `Bearer ${token}`).expect(201);

    await transitionIssue(issue, 'COMMUNITY_VERIFIED', { type: 'system', id: null }, 'test transition');

    const list = await request(app).get('/api/v1/notifications').set('Authorization', `Bearer ${token}`).expect(200);
    expect(list.body.unread).toBeGreaterThanOrEqual(1);
    const notif = list.body.notifications.find((x: { type: string }) => x.type === 'issue_status');
    expect(notif.title).toContain('Community verified');
    expect(notif.link).toBe(`/issues/${issue.slug}`);
    expect(await Notification.countDocuments({ userId: user._id })).toBeGreaterThanOrEqual(1);

    await request(app)
      .post('/api/v1/notifications/read')
      .set('Authorization', `Bearer ${token}`)
      .send({ ids: 'all' })
      .expect(200);
    const after = await request(app).get('/api/v1/notifications').set('Authorization', `Bearer ${token}`);
    expect(after.body.unread).toBe(0);
  });

  it('feed surfaces followed-issue timeline activity', async () => {
    const issue = await makeIssue('Streetlight pole leaning dangerously');
    const { token } = await createTestUser();
    await request(app).post(`/api/v1/issues/${issue.id}/follow`).set('Authorization', `Bearer ${token}`).expect(201);

    const feed = await request(app).get('/api/v1/users/me/feed').set('Authorization', `Bearer ${token}`).expect(200);
    expect(feed.body.items.length).toBeGreaterThanOrEqual(1);
    expect(feed.body.items[0].issue.slug).toBe(issue.slug);
    expect(feed.body.items[0].event.eventType).toBe('ISSUE_REPORTED');
  });
});

describe('poll deadline reminders (§7.7)', () => {
  it('notifies eligible non-voters once per milestone', async () => {
    const issue = await makeIssue('Water tanker mafia overcharging the layout');
    await transitionIssue(issue, 'COMMUNITY_VERIFIED', { type: 'system', id: null });
    const { token: mod } = await createTestUser({ roles: ['citizen', 'moderator'] });
    void mod;

    // Ward-scoped poll ending in 24h → 48h milestone applies.
    const poll = await createPoll(issue.id as string, null, {
      type: 'severity_scale',
      question: 'Deadline reminder severity question?',
      endsAt: new Date(Date.now() + 24 * 3_600_000),
    });

    const { user: eligible } = await createTestUser({
      location: { geoUnitId: geo.wardId, level: 'ward', changedAt: YESTERDAY },
    });
    const { user: outsider } = await createTestUser(); // no location → not eligible for ward poll

    const sent1 = await runPollDeadlineReminders();
    expect(sent1).toBeGreaterThanOrEqual(1);
    expect(
      await Notification.countDocuments({ userId: eligible._id, type: 'poll_deadline' }),
    ).toBe(1);
    expect(await Notification.countDocuments({ userId: outsider._id, type: 'poll_deadline' })).toBe(0);

    // Idempotent: second run adds nothing for the same milestone.
    await runPollDeadlineReminders();
    expect(
      await Notification.countDocuments({ userId: eligible._id, type: 'poll_deadline' }),
    ).toBe(1);
    void poll;
  });
});

describe('escalation reminders (§7.7, §12.8)', () => {
  it('emits ESCALATION_REMINDER once per (issue, milestone) + notifies followers', async () => {
    const issue = await makeIssue('Garbage transfer station stench unresolved');
    await transitionIssue(issue, 'COMMUNITY_VERIFIED', { type: 'system', id: null });
    await Issue.updateOne({ _id: issue.id }, { firstReportedAt: new Date(Date.now() - 65 * 86_400_000) });

    const { user: follower, token } = await createTestUser();
    await request(app).post(`/api/v1/issues/${issue.id}/follow`).set('Authorization', `Bearer ${token}`).expect(201);

    const emitted = await runEscalationReminders();
    expect(emitted).toBeGreaterThanOrEqual(2); // 30 and 60 crossed

    const events = await TimelineEvent.find({ issueId: new Types.ObjectId(issue.id as string), eventType: 'ESCALATION_REMINDER' });
    expect(events.map((e) => (e.payload as { day: number }).day).sort((a, b) => a - b)).toEqual([30, 60]);

    // Idempotent: rerun emits nothing new.
    expect(await runEscalationReminders()).toBe(0);
    expect(
      await Notification.countDocuments({ userId: follower._id, type: 'escalation' }),
    ).toBe(2);
  });
});

describe('trending buckets (§7.8)', () => {
  it('recomputes zsets and listIssues sort=trending reads them', async () => {
    const issue = await makeIssue('Trending pothole cluster on the main road');
    await Issue.updateOne({ _id: issue.id }, { 'counters.confirmations': 40, 'counters.comments': 10 });

    const buckets = await recomputeTrending();
    expect(buckets).toBeGreaterThanOrEqual(1);

    const wardBucket = await trendingIssues(`geo:${geo.wardId.toString()}`, 5);
    expect(wardBucket).toContain(issue.id as string);

    const res = await request(app)
      .get(`/api/v1/issues?sort=trending&geoUnitId=${geo.wardId.toString()}`)
      .expect(200);
    expect(res.body.issues[0].id).toBe(issue.id as string);
  });
});

describe('email digests (§7.7)', () => {
  it('sends the daily digest to verified-email users with the pref', async () => {
    await makeIssue('Digest-worthy civic problem of the day');
    await recomputeTrending();

    const { user } = await createTestUser({
      location: { geoUnitId: geo.wardId, level: 'ward', changedAt: YESTERDAY },
    });
    await User.updateOne(
      { _id: user._id },
      { email: 'digest@example.com', emailVerifiedAt: new Date(), 'prefs.emailDigest': 'daily' },
    );

    const before = sentMail.length;
    const sent = await runDigest('daily');
    expect(sent).toBe(1);
    const mail = sentMail[before]!;
    expect(mail.to).toBe('digest@example.com');
    expect(mail.subject).toContain('daily');
    expect(mail.text).toContain('Top issues near you');
  });
});
