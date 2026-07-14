import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Types } from 'mongoose';
import type { Express } from 'express';
import { startTestDb, stopTestDb } from '../../test/db.js';
import { createTestUser, seedGeoFixture, type GeoFixture } from '../../test/fixtures.js';
import { seedCategories } from '../../scripts/seed-demo.js';
import { createApp } from '../../app.js';
import { clearSettingsCache } from '../../lib/settings.js';
import { Category, Issue } from '../issues/model.js';
import { createIssue } from '../issues/service.js';
import { transitionIssue } from '../issues/state-machine.js';
import { Comment } from '../comments/model.js';
import { Media } from '../media/model.js';
import { Poll } from '../polls/model.js';
import { castVote, createPoll } from '../polls/service.js';
import { User } from '../users/model.js';
import { TimelineEvent } from '../timeline/model.js';
import { Notification } from '../notifications/model.js';
import { ModerationAction } from './model.js';
import { runIntegrityScan } from './velocity.js';
import { purgeDeletedPhones } from '../users/service.js';

let app: Express;
let geo: GeoFixture;
let categoryId: string;
const YESTERDAY = new Date(Date.now() - 86_400_000);

beforeAll(async () => {
  await startTestDb();
  app = createApp();
  geo = await seedGeoFixture();
  await seedCategories();
  categoryId = (await Category.findOne({ key: 'governance' }))!.id as string;
});
afterAll(stopTestDb);

async function moderator() {
  return createTestUser({ roles: ['citizen', 'moderator'] });
}
async function adminUser() {
  return createTestUser({ roles: ['citizen', 'admin'] });
}

let n = 0;
async function makeIssue(title: string, opts: { located?: boolean; force?: boolean } = {}) {
  const { user, token } = await createTestUser({ credibilityLevel: 'veteran' });
  const created = await createIssue(user.id as string, {
    title: `${title} ${++n}`,
    description: 'A long enough description for the moderation test fixtures to pass validation.',
    categoryId,
    force: opts.force ?? true,
    ...(opts.located === false ? {} : { location: { geoUnitId: geo.wardId.toString() } }),
  });
  if (!created.created) throw new Error('fixture collision');
  return { issue: created.issue, author: user, authorToken: token };
}

describe('flags (§5.15) + audit (§5.16)', () => {
  it('uphold hides the comment, docks −15 credibility, and audits', async () => {
    const { issue } = await makeIssue('Flaggable discussion target');
    const { user: author, token: authorToken } = await createTestUser({ credibilityScore: 50, credibilityLevel: 'trusted' });
    const commentRes = await request(app)
      .post(`/api/v1/issues/${issue.id}/comments`)
      .set('Authorization', `Bearer ${authorToken}`)
      .send({ body: 'Some flaggable nonsense content.' })
      .expect(201);
    const commentId = commentRes.body.comment.id as string;

    const { token: reporter } = await createTestUser();
    await request(app)
      .post('/api/v1/flags')
      .set('Authorization', `Bearer ${reporter}`)
      .send({ targetType: 'comment', targetId: commentId, reason: 'spam' })
      .expect(201);
    // duplicate flag by same reporter → 409
    const dup = await request(app)
      .post('/api/v1/flags')
      .set('Authorization', `Bearer ${reporter}`)
      .send({ targetType: 'comment', targetId: commentId, reason: 'abuse' });
    expect(dup.status).toBe(409);

    const { token: mod } = await moderator();
    const queue = await request(app).get('/api/v1/mod/flags?status=open').set('Authorization', `Bearer ${mod}`).expect(200);
    const flag = queue.body.flags.find((f: { targetId: string }) => f.targetId === commentId);
    expect(flag).toBeTruthy();

    await request(app)
      .post(`/api/v1/mod/flags/${flag.id}/resolve`)
      .set('Authorization', `Bearer ${mod}`)
      .send({ outcome: 'upheld' })
      .expect(200);

    expect((await Comment.findById(commentId))!.status).toBe('flagged_hidden');
    expect((await User.findById(author._id))!.credibilityScore).toBe(35); // 50 − 15
    expect(await ModerationAction.countDocuments({ action: 'flag_upheld' })).toBeGreaterThanOrEqual(1);

    const again = await request(app)
      .post(`/api/v1/mod/flags/${flag.id}/resolve`)
      .set('Authorization', `Bearer ${mod}`)
      .send({ outcome: 'dismissed' });
    expect(again.status).toBe(409);
  });

  it('rejects non-moderators from the queues', async () => {
    const { token } = await createTestUser();
    expect((await request(app).get('/api/v1/mod/flags').set('Authorization', `Bearer ${token}`)).status).toBe(403);
    expect((await request(app).get('/api/v1/admin/users').set('Authorization', `Bearer ${token}`)).status).toBe(403);
  });
});

describe('duplicate merge (§7.2)', () => {
  it('merges: losing → MERGED with winner slug, engagement re-pointed, both timelines updated', async () => {
    const { issue: winner } = await makeIssue('Blocked storm drain flooding the underpass');
    // Forced near-duplicate creates the pending row.
    const { user: dupAuthor } = await createTestUser({ credibilityLevel: 'veteran' });
    const dupRes = await createIssue(dupAuthor.id as string, {
      title: `Blocked storm drain flooding the underpass ${n}`,
      description: 'A long enough duplicate description for the merge test to pass validation.',
      categoryId,
      force: true,
      location: { geoUnitId: geo.wardId.toString() },
    });
    if (!dupRes.created) throw new Error('expected forced creation');
    const losing = dupRes.issue;

    // Engagement on the losing issue.
    const { user: fan, token: fanToken } = await createTestUser();
    await request(app).post(`/api/v1/issues/${losing.id}/follow`).set('Authorization', `Bearer ${fanToken}`).expect(201);
    await request(app).post(`/api/v1/issues/${losing.id}/confirm`).set('Authorization', `Bearer ${fanToken}`).expect(201);
    void fan;

    const { token: mod } = await moderator();
    const queue = await request(app).get('/api/v1/mod/duplicates').set('Authorization', `Bearer ${mod}`).expect(200);
    const row = queue.body.duplicates.find((d: { issue: { id: string } }) => d.issue.id === (losing.id as string));
    expect(row).toBeTruthy();
    expect(row.candidate.id).toBe(winner.id as string);

    await request(app).post(`/api/v1/mod/duplicates/${row.id}/merge`).set('Authorization', `Bearer ${mod}`).expect(200);

    const losingPublic = await request(app).get(`/api/v1/issues/${losing.slug}`).expect(200);
    expect(losingPublic.body.issue.status).toBe('MERGED');
    expect(losingPublic.body.issue.mergedIntoSlug).toBe(winner.slug);

    const winnerDoc = await Issue.findById(winner.id);
    expect(winnerDoc!.counters.confirmations).toBe(1);
    expect(winnerDoc!.counters.followers).toBe(1);

    const merged = await TimelineEvent.find({ eventType: 'ISSUE_MERGED', 'payload.fromIssueId': losing.id });
    expect(merged.map((e) => e.issueId.toString()).sort()).toEqual(
      [losing.id as string, winner.id as string].sort(),
    );
  });
});

describe('mod status + timeline authoring (§6)', () => {
  it('validates transitions against the state machine', async () => {
    const { issue } = await makeIssue('Transition target issue');
    const { token: mod } = await moderator();

    await request(app)
      .post(`/api/v1/mod/issues/${issue.id}/status`)
      .set('Authorization', `Bearer ${mod}`)
      .send({ to: 'COMMUNITY_VERIFIED', reason: 'Verified offline' })
      .expect(200);

    const invalid = await request(app)
      .post(`/api/v1/mod/issues/${issue.id}/status`)
      .set('Authorization', `Bearer ${mod}`)
      .send({ to: 'REPORTED' });
    expect(invalid.status).toBe(409);
    expect(invalid.body.error.code).toBe('INVALID_TRANSITION');
  });

  it('official response hits the timeline, sets officialResponseAt, notifies followers', async () => {
    const { issue } = await makeIssue('Issue awaiting an official response');
    const { user: follower, token: followerToken } = await createTestUser();
    await request(app).post(`/api/v1/issues/${issue.id}/follow`).set('Authorization', `Bearer ${followerToken}`).expect(201);

    const { token: mod } = await moderator();
    await request(app)
      .post(`/api/v1/mod/issues/${issue.id}/timeline`)
      .set('Authorization', `Bearer ${mod}`)
      .send({ type: 'OFFICIAL_RESPONSE_LOGGED', summary: 'BBMP has scheduled repairs for next week.', authority: 'BBMP' })
      .expect(201);

    expect((await Issue.findById(issue.id))!.officialResponseAt).not.toBeNull();
    const event = await TimelineEvent.findOne({ issueId: issue._id, eventType: 'OFFICIAL_RESPONSE_LOGGED' });
    expect((event!.payload as { authority: string }).authority).toBe('BBMP');
    expect(await Notification.countDocuments({ userId: follower._id, type: 'official_response' })).toBe(1);
  });
});

describe('L2 review (§6)', () => {
  it('submit → queue → approve → tier L2', async () => {
    const { user, token } = await createTestUser();
    await request(app)
      .post('/api/v1/users/me/l2')
      .set('Authorization', `Bearer ${token}`)
      .send({ method: 'utility_bill', geoUnitId: geo.wardId.toString(), evidenceMediaIds: [new Types.ObjectId().toString()] })
      .expect(201);

    const { token: mod } = await moderator();
    const queue = await request(app).get('/api/v1/mod/l2-queue').set('Authorization', `Bearer ${mod}`).expect(200);
    expect(queue.body.queue.some((q: { userId: string }) => q.userId === (user.id as string))).toBe(true);

    await request(app)
      .post(`/api/v1/mod/l2/${user.id}/review`)
      .set('Authorization', `Bearer ${mod}`)
      .send({ approve: true })
      .expect(200);

    const me = await request(app).get('/api/v1/users/me/l2').set('Authorization', `Bearer ${token}`).expect(200);
    expect(me.body.verificationTier).toBe('L2');
    expect(me.body.l2.status).toBe('approved');
  });
});

describe('media review (§6) + §7.5 credibility', () => {
  it('approving inside_scope evidence gives the owner +3', async () => {
    const { user: owner } = await createTestUser({ credibilityScore: 10 });
    const { issue } = await makeIssue('Issue with reviewable media');
    const media = await Media.create({
      ownerId: owner._id,
      issueId: issue._id,
      kind: 'image',
      s3Key: `uploads/${owner.id}/review-me.jpg`,
      mime: 'image/jpeg',
      bytes: 1234,
      exif: { takenAt: null, gps: null, device: null },
      geoMatch: 'inside_scope',
      processedAt: new Date(),
    });

    const { token: mod } = await moderator();
    const queue = await request(app).get('/api/v1/mod/media').set('Authorization', `Bearer ${mod}`).expect(200);
    expect(queue.body.media.some((m: { id: string }) => m.id === (media.id as string))).toBe(true);

    await request(app)
      .post(`/api/v1/mod/media/${media.id}/review`)
      .set('Authorization', `Bearer ${mod}`)
      .send({ approve: true })
      .expect(200);

    expect((await Media.findById(media.id))!.moderationStatus).toBe('approved');
    expect((await User.findById(owner._id))!.credibilityScore).toBe(13);
  });
});

describe('poll voiding (§7.4) + velocity alerts', () => {
  it('voids with mandatory reason, penalizes voters −30, notes the timeline', async () => {
    const { issue } = await makeIssue('Poll void target issue');
    await transitionIssue(await Issue.findById(issue.id).then((d) => d!), 'COMMUNITY_VERIFIED', { type: 'system', id: null });
    const poll = await createPoll(issue.id as string, null, { type: 'severity_scale', question: 'Void-target severity poll question?' });

    const voters = [];
    for (let i = 0; i < 2; i++) {
      const { user } = await createTestUser({
        credibilityScore: 60,
        credibilityLevel: 'trusted',
        location: { geoUnitId: geo.wardId, level: 'ward', changedAt: YESTERDAY },
      });
      await castVote(poll.id as string, user.id as string, 4, { ipHash: `voter-${i}`, deviceFingerprintHash: null });
      voters.push(user);
    }

    const { token: mod } = await moderator();
    const missingReason = await request(app)
      .post(`/api/v1/mod/polls/${poll.id}/void`)
      .set('Authorization', `Bearer ${mod}`)
      .send({});
    expect(missingReason.status).toBe(400); // reason is mandatory

    await request(app)
      .post(`/api/v1/mod/polls/${poll.id}/void`)
      .set('Authorization', `Bearer ${mod}`)
      .send({ reason: 'Coordinated voting pattern confirmed by integrity scan.' })
      .expect(200);

    expect((await Poll.findById(poll.id))!.status).toBe('voided');
    for (const voter of voters) {
      expect((await User.findById(voter._id))!.credibilityScore).toBe(30); // 60 − 30
    }
    const note = await TimelineEvent.findOne({ issueId: issue._id, eventType: 'MODERATOR_NOTE' });
    expect((note!.payload as { note: string }).note).toContain('Poll voided');
  });

  it('flags shared-ipHash concentration on national polls (tighter sensitivity)', async () => {
    const { issue } = await makeIssue('National astroturf target issue', { located: false });
    await transitionIssue(await Issue.findById(issue.id).then((d) => d!), 'COMMUNITY_VERIFIED', { type: 'system', id: null });
    const poll = await createPoll(issue.id as string, null, { type: 'binary', question: 'Astroturf-target binary poll question?' });

    // 20 votes, 10 of them from one ipHash → 50% > 30% national threshold.
    for (let i = 0; i < 20; i++) {
      const { user } = await createTestUser();
      await castVote(poll.id as string, user.id as string, i % 2 === 0 ? 'yes' : 'no', {
        ipHash: i < 10 ? 'shared-cybercafe' : `ip-${i}`,
        deviceFingerprintHash: null,
      });
    }

    const alerts = await runIntegrityScan();
    expect(alerts).toBeGreaterThanOrEqual(1);

    const { token: mod } = await moderator();
    const list = await request(app).get('/api/v1/mod/alerts').set('Authorization', `Bearer ${mod}`).expect(200);
    const alert = list.body.alerts.find(
      (a: { payload: { kind: string; pollId: string } }) => a.payload.kind === 'ip_concentration' && a.payload.pollId === (poll.id as string),
    );
    expect(alert).toBeTruthy();
    expect(alert.payload.share).toBeGreaterThanOrEqual(0.5);

    // Deduped for 24h.
    expect(await runIntegrityScan()).toBe(0);
  });
});

describe('admin (§6)', () => {
  it('role grant + suspend, both audited; analytics overview shape', async () => {
    const { token: admin } = await adminUser();
    const { user: citizen } = await createTestUser();

    await request(app)
      .post(`/api/v1/admin/users/${citizen.id}/role`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ role: 'moderator', grant: true })
      .expect(200);
    expect((await User.findById(citizen._id))!.roles).toContain('moderator');

    await request(app)
      .post(`/api/v1/admin/users/${citizen.id}/suspend`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ suspend: true, reason: 'test' })
      .expect(200);
    expect((await User.findById(citizen._id))!.status).toBe('suspended');
    expect(await ModerationAction.countDocuments({ action: 'user_suspended' })).toBeGreaterThanOrEqual(1);

    const analytics = await request(app).get('/api/v1/admin/analytics/overview').set('Authorization', `Bearer ${admin}`).expect(200);
    expect(analytics.body.activity).toHaveProperty('dau');
    expect(analytics.body.activity.retentionApprox).toHaveProperty('d7');
    expect(analytics.body.issues.byScope).toBeTruthy();
    expect(analytics.body.polls).toHaveProperty('quorumMetRate');
  });

  it('quorum defaults and scope rules are runtime-configurable (§3 D2/D10)', async () => {
    const { token: admin } = await adminUser();

    await request(app)
      .patch('/api/v1/admin/quorum-defaults')
      .set('Authorization', `Bearer ${admin}`)
      .send({ location: { minTotalVotes: 7, minVerifiedVotes: 2, minActiveAreaShare: 0.05 } })
      .expect(200);
    clearSettingsCache();

    const { issue } = await makeIssue('Quorum-settings poll target');
    await transitionIssue(await Issue.findById(issue.id).then((d) => d!), 'COMMUNITY_VERIFIED', { type: 'system', id: null });
    const poll = await createPoll(issue.id as string, null, { type: 'severity_scale', question: 'Settings-driven quorum poll question?' });
    expect(poll.quorum.minTotalVotes).toBe(7);
    expect(poll.quorum.minActiveAreaShare).toBe(0.05);

    // Lower the national gate to 'new' — a fresh user can now raise national issues.
    await request(app)
      .patch('/api/v1/admin/scope-creation-rules')
      .set('Authorization', `Bearer ${admin}`)
      .send({ national: 'new' })
      .expect(200);
    clearSettingsCache();

    const { token: newbie } = await createTestUser();
    const res = await request(app)
      .post('/api/v1/issues')
      .set('Authorization', `Bearer ${newbie}`)
      .send({
        title: 'Fresh citizen national issue after rules change',
        description: 'The national gate was lowered by the admin so this should be allowed now.',
        categoryId,
      });
    expect(res.status).toBe(201);
    expect(res.body.issue.scope).toBe('national');
  });
});

describe('account deletion (§8.8)', () => {
  it('soft-deletes, masks public surfaces, frees the phone, purges after retention', async () => {
    const { user, token } = await createTestUser();
    const handle = user.handle;
    const originalPhoneHash = user.phoneHash;

    await request(app)
      .delete('/api/v1/users/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ confirm: true })
      .expect(200);

    // Old token no longer resolves to an account.
    expect((await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${token}`)).status).toBe(404);
    expect((await request(app).get(`/api/v1/users/${handle}`)).status).toBe(404);

    const doc = await User.findById(user._id);
    expect(doc!.deletedAt).not.toBeNull();
    expect(doc!.phoneHash).toMatch(/^deleted:/);
    expect(await User.findOne({ phoneHash: originalPhoneHash })).toBeNull(); // number freed
    expect(doc!.phoneEncrypted).not.toBe(''); // retained until the window passes

    // Push past the retention window, run the purge job.
    await User.collection.updateOne({ _id: user._id }, { $set: { deletedAt: new Date(Date.now() - 200 * 86_400_000) } });
    const purged = await purgeDeletedPhones();
    expect(purged).toBeGreaterThanOrEqual(1);
    expect((await User.findById(user._id))!.phoneEncrypted).toBe('');
  });
});
