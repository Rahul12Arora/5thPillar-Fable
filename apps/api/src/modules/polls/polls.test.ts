import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Types } from 'mongoose';
import type { Express } from 'express';
import { startTestDb, stopTestDb } from '../../test/db.js';
import { createTestUser, seedGeoFixture, type GeoFixture } from '../../test/fixtures.js';
import { seedCategories } from '../../scripts/seed-demo.js';
import { createApp } from '../../app.js';
import { eventBus } from '../../lib/event-bus.js';
import { Category, Issue } from '../issues/model.js';
import { createIssue } from '../issues/service.js';
import { transitionIssue } from '../issues/state-machine.js';
import { GeoUnit } from '../geo/model.js';
import { Poll, Vote } from './model.js';
import { sweepPolls } from './closing.js';

let app: Express;
let geo: GeoFixture;
let categoryId: string;
const YESTERDAY = new Date(Date.now() - 86_400_000);

beforeAll(async () => {
  await startTestDb();
  app = createApp();
  geo = await seedGeoFixture();
  await seedCategories();
  categoryId = (await Category.findOne({ key: 'civic_infrastructure' }))!.id as string;
  await Issue.init();
  await Vote.init(); // unique {pollId,userId} must exist before the concurrency test
});
afterAll(stopTestDb);

let titleCounter = 0;
/** Issue already at COMMUNITY_VERIFIED, ready for a poll. */
async function verifiedIssue(opts: { national?: boolean } = {}) {
  const { user, token } = await createTestUser({
    credibilityLevel: 'veteran',
    location: { geoUnitId: geo.wardId, level: 'ward', changedAt: YESTERDAY },
  });
  const result = await createIssue(user.id as string, {
    title: `Poll target issue number ${++titleCounter} ${Math.random().toString(36).slice(2, 6)}`,
    description: 'A sufficiently long description of the issue that this poll will measure.',
    categoryId,
    force: true, // fixture titles are intentionally similar — skip dedupe here
    ...(opts.national ? {} : { location: { geoUnitId: geo.wardId.toString() } }),
  });
  if (!result.created) throw new Error('fixture issue collided with duplicates');
  await transitionIssue(result.issue, 'COMMUNITY_VERIFIED', { type: 'system', id: null });
  return { issue: result.issue, authorToken: token };
}

async function moderator() {
  return createTestUser({ roles: ['citizen', 'moderator'] });
}

/** L1/L2 voter declared in the fixture ward before any poll opens. */
async function wardVoter(tier: 'L1' | 'L2' = 'L1') {
  return createTestUser({
    verificationTier: tier,
    location: { geoUnitId: geo.wardId, level: 'ward', changedAt: YESTERDAY },
  });
}

function vote(pollId: string, token: string, choice: string | number) {
  return request(app)
    .post(`/api/v1/polls/${pollId}/votes`)
    .set('Authorization', `Bearer ${token}`)
    .send({ choice });
}

describe('poll creation (§5.8)', () => {
  it('moderator opens a severity poll; issue moves to CONSENSUS_BUILDING', async () => {
    const { issue } = await verifiedIssue();
    const { token: mod } = await moderator();
    const res = await request(app)
      .post(`/api/v1/issues/${issue.id}/polls`)
      .set('Authorization', `Bearer ${mod}`)
      .send({ type: 'severity_scale', question: 'How severe is this issue for you?' })
      .expect(201);
    expect(res.body.poll.status).toBe('open');
    expect(res.body.poll.scope).toBe('ward');
    expect(res.body.poll.eligibility.geoUnitIds).toEqual([geo.wardId.toString()]);
    expect(res.body.poll.quorum.minActiveAreaShare).toBe(0.3); // location defaults (§3 D2)

    const updated = await Issue.findById(issue.id);
    expect(updated!.status).toBe('CONSENSUS_BUILDING');

    const tl = await request(app).get(`/api/v1/issues/${issue.id}/timeline?limit=50`).expect(200);
    const types = tl.body.events.map((e: { eventType: string }) => e.eventType);
    expect(types).toContain('POLL_OPENED');
  });

  it('non-moderators cannot create polls; REPORTED issues are not pollable', async () => {
    const { issue, authorToken } = await verifiedIssue();
    const denied = await request(app)
      .post(`/api/v1/issues/${issue.id}/polls`)
      .set('Authorization', `Bearer ${authorToken}`)
      .send({ type: 'binary', question: 'Should this be fixed this quarter?' });
    expect(denied.status).toBe(403);

    const { user } = await createTestUser({ credibilityLevel: 'veteran' });
    const reported = await createIssue(user.id as string, {
      title: 'Still only reported national issue for poll gating',
      description: 'This issue has not been community verified yet so no poll can open.',
      categoryId,
    });
    const { token: mod } = await moderator();
    if (!reported.created) throw new Error('fixture collision');
    const notPollable = await request(app)
      .post(`/api/v1/issues/${reported.issue.id}/polls`)
      .set('Authorization', `Bearer ${mod}`)
      .send({ type: 'binary', question: 'Should this be escalated right away?' });
    expect(notPollable.status).toBe(409);
  });

  it('national poll defaults to breadth quorum (§3 D2)', async () => {
    const { issue } = await verifiedIssue({ national: true });
    const { token: mod } = await moderator();
    const res = await request(app)
      .post(`/api/v1/issues/${issue.id}/polls`)
      .set('Authorization', `Bearer ${mod}`)
      .send({ type: 'binary', question: 'Do you support this national demand?' })
      .expect(201);
    expect(res.body.poll.eligibility.geoUnitIds).toEqual([]);
    expect(res.body.poll.quorum.minDistinctRegions).toBe(10);
    expect(res.body.poll.quorum.minActiveAreaShare).toBeNull();
    expect(res.body.poll.quorum.breadthLevel).toBe('state');
  });
});

describe('eligibility (§3 Decision 8, §12.4)', () => {
  async function wardPoll() {
    const { issue } = await verifiedIssue();
    const { token: mod } = await moderator();
    const res = await request(app)
      .post(`/api/v1/issues/${issue.id}/polls`)
      .set('Authorization', `Bearer ${mod}`)
      .send({ type: 'severity_scale', question: 'How severe is this ward issue today?' });
    return res.body.poll.id as string;
  }

  it('location poll: matching ward voter accepted, others rejected with precise codes', async () => {
    const pollId = await wardPoll();

    const { token: matching } = await wardVoter();
    expect((await vote(pollId, matching, 4)).status).toBe(201);

    const { token: noLocation } = await createTestUser();
    const denied1 = await vote(pollId, noLocation, 3);
    expect(denied1.status).toBe(403);
    expect(denied1.body.error.code).toBe('LOCATION_REQUIRED');

    const { token: elsewhere } = await createTestUser({
      location: { geoUnitId: geo.stateId, level: 'state', changedAt: YESTERDAY },
    });
    const denied2 = await vote(pollId, elsewhere, 3);
    expect(denied2.status).toBe(403);
    expect(denied2.body.error.code).toBe('LOCATION_NOT_ELIGIBLE');

    // Declared location AFTER the poll opened ⇒ no eligibility for this poll.
    const { token: lateMover } = await createTestUser({
      location: { geoUnitId: geo.wardId, level: 'ward', changedAt: new Date(Date.now() + 1000) },
    });
    const denied3 = await vote(pollId, lateMover, 3);
    expect(denied3.status).toBe(403);
    expect(denied3.body.error.code).toBe('LOCATION_CHANGED_AFTER_OPEN');
  });

  it('national poll accepts L1 voters with AND without a location; rejects out-of-country', async () => {
    const { issue } = await verifiedIssue({ national: true });
    const { token: mod } = await moderator();
    const created = await request(app)
      .post(`/api/v1/issues/${issue.id}/polls`)
      .set('Authorization', `Bearer ${mod}`)
      .send({ type: 'binary', question: 'Do you support this becoming policy?' });
    const pollId = created.body.poll.id as string;

    const { token: located } = await wardVoter();
    expect((await vote(pollId, located, 'yes')).status).toBe(201);

    const { token: unlocated } = await createTestUser();
    expect((await vote(pollId, unlocated, 'no')).status).toBe(201);

    const { token: foreign } = await createTestUser({ phoneCountry: 'XX' });
    const denied = await vote(pollId, foreign, 'yes');
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('PHONE_COUNTRY_NOT_ALLOWED');

    const poll = await Poll.findById(pollId);
    expect(poll!.liveCounters.totalVotes).toBe(2);
    expect(poll!.liveCounters.distinctRegions).toBe(1); // one located voter's state
  });
});

describe('vote integrity (§12.1, §8.3)', () => {
  it('CONCURRENCY: N parallel votes by one user persist exactly once', async () => {
    const { issue } = await verifiedIssue();
    const { token: mod } = await moderator();
    const created = await request(app)
      .post(`/api/v1/issues/${issue.id}/polls`)
      .set('Authorization', `Bearer ${mod}`)
      .send({ type: 'severity_scale', question: 'Concurrency severity poll question?' });
    const pollId = created.body.poll.id as string;

    const { user, token } = await wardVoter();
    const results = await Promise.all(Array.from({ length: 10 }, () => vote(pollId, token, 5)));
    const succeeded = results.filter((r) => r.status === 201);
    const conflicted = results.filter((r) => r.status === 409);
    expect(succeeded).toHaveLength(1);
    expect(conflicted).toHaveLength(9);

    expect(await Vote.countDocuments({ pollId: new Types.ObjectId(pollId), userId: user._id })).toBe(1);
    const poll = await Poll.findById(pollId);
    expect(poll!.liveCounters.totalVotes).toBe(1); // counter moved with the txn exactly once
  });

  it('my-vote returns only the caller’s own choice; poll payloads never pair user↔choice', async () => {
    const { issue } = await verifiedIssue();
    const { token: mod } = await moderator();
    const created = await request(app)
      .post(`/api/v1/issues/${issue.id}/polls`)
      .set('Authorization', `Bearer ${mod}`)
      .send({ type: 'severity_scale', question: 'Privacy check severity poll question?' });
    const pollId = created.body.poll.id as string;

    const { user, token } = await wardVoter();
    await vote(pollId, token, 2).expect(201);

    const mine = await request(app).get(`/api/v1/polls/${pollId}/my-vote`).set('Authorization', `Bearer ${token}`);
    expect(mine.body.vote.choice).toBe('2');

    const open = await request(app).get(`/api/v1/polls/${pollId}`).expect(200);
    const raw = JSON.stringify(open.body);
    expect(raw).not.toContain(user.id as string);
    expect(raw).not.toContain(user.handle);
  });
});

describe('hidden distribution + closing (§3 D4, §7.3, §7.1)', () => {
  it('leaks no distribution while open; closes with snapshot, severity, MANDATED', async () => {
    const { issue } = await verifiedIssue();
    // Give the ward a live denominator: 4 active users ⇒ 3 votes = 75% share.
    await GeoUnit.updateOne({ _id: geo.wardId }, { 'stats.activeUsers30d': 4 });

    const { token: mod } = await moderator();
    const created = await request(app)
      .post(`/api/v1/issues/${issue.id}/polls`)
      .set('Authorization', `Bearer ${mod}`)
      .send({
        type: 'severity_scale',
        question: 'Final severity before mandate — how bad is it?',
        quorum: { minTotalVotes: 3, minVerifiedVotes: 1, minActiveAreaShare: 0.5 },
      })
      .expect(201);
    const pollId = created.body.poll.id as string;

    const { token: v1 } = await wardVoter('L1');
    const { token: v2 } = await wardVoter('L1');
    const { token: v3 } = await wardVoter('L2');
    await vote(pollId, v1, 5).expect(201);
    await vote(pollId, v2, 5).expect(201);
    await vote(pollId, v3, 4).expect(201);

    // OPEN: participation is public, the distribution is nowhere in the payload.
    const open = await request(app).get(`/api/v1/polls/${pollId}`).expect(200);
    expect(open.body.poll.participation).toMatchObject({ totalVotes: 3, verifiedVotes: 1 });
    const openRaw = JSON.stringify(open.body);
    expect(openRaw).not.toContain('distribution');
    expect(openRaw).not.toContain('resultsSnapshot');
    expect(openRaw).not.toContain('severityMean');

    // Force due, then run the sweep (the same code the BullMQ job runs).
    await Poll.updateOne({ _id: pollId }, { endsAt: new Date(Date.now() - 1000) });
    const swept = await sweepPolls();
    expect(swept.closed).toBeGreaterThanOrEqual(1);

    const closed = await request(app).get(`/api/v1/polls/${pollId}`).expect(200);
    expect(closed.body.poll.status).toBe('closed');
    expect(closed.body.poll.resultsSnapshot.distribution).toEqual({ '5': 2, '4': 1 });
    expect(closed.body.poll.resultsSnapshot.quorumMet).toBe(true);
    expect(closed.body.poll.resultsSnapshot.severityMean).toBeCloseTo(4.67, 1);

    // §7.1: quorum + severity floor (3.5 for ward) ⇒ MANDATED; severity 0–100 on the issue.
    const after = await Issue.findById(issue.id);
    expect(after!.status).toBe('MANDATED');
    expect(after!.severityScore).toBe(93);
    expect(after!.counters.totalVotes).toBe(3);
    expect(after!.counters.verifiedVotes).toBe(1);

    const tl = await request(app).get(`/api/v1/issues/${issue.id}/timeline?limit=50`).expect(200);
    const types = tl.body.events.map((e: { eventType: string }) => e.eventType);
    expect(types).toEqual(expect.arrayContaining(['POLL_OPENED', 'POLL_CLOSED', 'POLL_RESULT']));
    const result = tl.body.events.find((e: { eventType: string }) => e.eventType === 'POLL_RESULT');
    expect(result.payload.quorumMet).toBe(true);
  });

  it('quorum miss keeps the issue in CONSENSUS_BUILDING', async () => {
    const { issue } = await verifiedIssue({ national: true });
    const { token: mod } = await moderator();
    const created = await request(app)
      .post(`/api/v1/issues/${issue.id}/polls`)
      .set('Authorization', `Bearer ${mod}`)
      .send({ type: 'severity_scale', question: 'National severity without quorum reached?' });
    const pollId = created.body.poll.id as string;

    const { token } = await wardVoter();
    await vote(pollId, token, 5).expect(201);

    await Poll.updateOne({ _id: pollId }, { endsAt: new Date(Date.now() - 1000) });
    await sweepPolls();

    const closed = await request(app).get(`/api/v1/polls/${pollId}`).expect(200);
    expect(closed.body.poll.resultsSnapshot.quorumMet).toBe(false); // 1 vote ≪ 25000/2500/10
    expect((await Issue.findById(issue.id))!.status).toBe('CONSENSUS_BUILDING');
  });
});

describe('auto-poll trigger (§7.1)', () => {
  it('opens a severity poll automatically at the confirmation threshold', async () => {
    const { issue } = await verifiedIssue();
    await eventBus.emit('issue.confirmation_milestone', { issueId: issue.id as string, count: 50 });

    const poll = await Poll.findOne({ issueId: issue._id, trigger: 'auto_confirmation_threshold' });
    expect(poll).not.toBeNull();
    expect(poll!.type).toBe('severity_scale');
    expect(poll!.status).toBe('open');

    // Idempotent: a second milestone does not stack another poll.
    await eventBus.emit('issue.confirmation_milestone', { issueId: issue.id as string, count: 100 });
    expect(await Poll.countDocuments({ issueId: issue._id })).toBe(1);
  });
});
