import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { startTestDb, stopTestDb } from '../../test/db.js';
import { createTestUser, seedGeoFixture, type GeoFixture } from '../../test/fixtures.js';
import { seedCategories } from '../../scripts/seed-demo.js';
import { createApp } from '../../app.js';
import { Category, DuplicateCandidate, Issue } from './model.js';

let app: Express;
let geo: GeoFixture;
let categoryId: string;

beforeAll(async () => {
  await startTestDb();
  app = createApp();
  geo = await seedGeoFixture();
  await seedCategories();
  categoryId = (await Category.findOne({ key: 'civic_infrastructure' }))!.id as string;
  await Issue.init(); // 2dsphere + text indexes must exist before $near/$text queries
});
afterAll(stopTestDb);

function post(token: string, body: Record<string, unknown>, force = false) {
  return request(app)
    .post(`/api/v1/issues${force ? '?force=true' : ''}`)
    .set('Authorization', `Bearer ${token}`)
    .send(body);
}

// Titles must be genuinely dissimilar or duplicate detection (correctly) fires.
const TITLE_POOL = [
  'Overflowing storm drains near the metro pillar crossing',
  'Unsafe school zone crossing lacks a traffic warden',
  'Frequent power cuts damaging home appliances in summer',
  'Public park gym equipment rusted beyond safe use',
  'Contaminated borewell water supply in the old market area',
  'Ambulance access blocked by illegal parking rows',
  'Stray cattle on the highway service road at night',
  'Mosquito breeding in the abandoned construction pit',
  'Bus shelter roof collapsed after last month rains',
  'Playground land encroached by private parking operators',
  'Ration shop timings exclude daily-wage workers entirely',
  'Library building declared unsafe but still in daily use',
];
let titleIdx = 0;

const baseIssue = () => ({
  title: `${TITLE_POOL[titleIdx++ % TITLE_POOL.length]} ${Math.random().toString(36).slice(2, 6)}`,
  description: 'A sufficiently long description of a real civic problem that citizens face daily.',
  categoryId,
});

describe('issue creation: optional location → derived scope (§5.5)', () => {
  it('creates a NATIONAL issue when no location is given (veteran gate, Decision 10)', async () => {
    const { token } = await createTestUser({ credibilityLevel: 'veteran' });
    const res = await post(token, { ...baseIssue(), title: 'Review the national education curriculum framework' });
    expect(res.status).toBe(201);
    expect(res.body.issue.scope).toBe('national');
    expect(res.body.issue.location).toBeNull();
    expect(res.body.issue.status).toBe('REPORTED');
    expect(res.body.issue.slug).toMatch(/^review-the-national/);

    const tl = await request(app).get(`/api/v1/issues/${res.body.issue.id}/timeline`).expect(200);
    expect(tl.body.events[0].seq).toBe(1);
    expect(tl.body.events[0].eventType).toBe('ISSUE_REPORTED');
    expect(tl.body.events[0].payload.scope).toBe('national');
  });

  it('blocks new-credibility users from national scope but allows ward scope', async () => {
    const { token } = await createTestUser();
    const national = await post(token, baseIssue());
    expect(national.status).toBe(403);
    expect(national.body.error.code).toBe('SCOPE_GATE');

    const ward = await post(token, { ...baseIssue(), location: { geoUnitId: geo.wardId.toString() } });
    expect(ward.status).toBe(201);
    expect(ward.body.issue.scope).toBe('ward');
    expect(ward.body.issue.location.geoUnit.name).toBe('Testville');
  });

  it('gates state scope at trusted credibility', async () => {
    const { token: newbie } = await createTestUser();
    const denied = await post(newbie, { ...baseIssue(), location: { geoUnitId: geo.stateId.toString() } });
    expect(denied.status).toBe(403);

    const { token: trusted } = await createTestUser({ credibilityLevel: 'trusted' });
    const ok = await post(trusted, { ...baseIssue(), location: { geoUnitId: geo.stateId.toString() } });
    expect(ok.status).toBe(201);
    expect(ok.body.issue.scope).toBe('state');
  });

  it('derives ward scope from a lat/lng pin', async () => {
    const { token } = await createTestUser();
    const res = await post(token, { ...baseIssue(), location: { lat: geo.insideWard.lat, lng: geo.insideWard.lng } });
    expect(res.status).toBe(201);
    expect(res.body.issue.scope).toBe('ward');
    expect(res.body.issue.location.point).toEqual([geo.insideWard.lng, geo.insideWard.lat]);
  });
});

describe('duplicate detection (§7.2)', () => {
  it('flags near-identical titles, then allows ?force=true with a moderator review row', async () => {
    const { token: a } = await createTestUser();
    const first = await post(a, {
      ...baseIssue(),
      title: 'Streetlights broken along the lake road stretch',
      location: { lat: geo.insideWard.lat, lng: geo.insideWard.lng },
    });
    expect(first.status).toBe(201);

    const { token: b } = await createTestUser();
    const dup = await post(b, {
      ...baseIssue(),
      title: 'Streetlights broken on the lake road stretch',
      location: { lat: geo.insideWard.lat + 0.001, lng: geo.insideWard.lng },
    });
    expect(dup.status).toBe(409);
    expect(dup.body.duplicates[0].slug).toBe(first.body.issue.slug);
    expect(dup.body.duplicates[0].distanceMeters).toBeLessThan(500);

    const forced = await post(b, {
      ...baseIssue(),
      title: 'Streetlights broken on the lake road stretch',
      location: { lat: geo.insideWard.lat + 0.001, lng: geo.insideWard.lng },
    }, true);
    expect(forced.status).toBe(201);
    const review = await DuplicateCandidate.findOne({ issueId: forced.body.issue.id });
    expect(review?.status).toBe('pending');
    expect(review?.signals.textSim).toBeGreaterThan(0.5);
  });

  it('dedupes national issues on text alone with a stricter threshold', async () => {
    const { token: a } = await createTestUser({ credibilityLevel: 'veteran' });
    await post(a, { ...baseIssue(), title: 'Ban single-use plastics in packaged food delivery' }).expect(201);

    const { token: b } = await createTestUser({ credibilityLevel: 'veteran' });
    const dup = await post(b, { ...baseIssue(), title: 'Ban single-use plastics in packaged food deliveries' });
    expect(dup.status).toBe(409);
  });
});

describe('confirmations → COMMUNITY_VERIFIED automation (§7.1)', () => {
  it('auto-verifies at 10 distinct confirmations with milestone + status events', async () => {
    const { token: author } = await createTestUser();
    const created = await post(author, {
      ...baseIssue(),
      title: 'Garbage black spot behind the market building',
      location: { geoUnitId: geo.wardId.toString() },
    });
    const issueId = created.body.issue.id as string;

    for (let i = 0; i < 10; i++) {
      const { token } = await createTestUser();
      const res = await request(app)
        .post(`/api/v1/issues/${issueId}/confirm`)
        .set('Authorization', `Bearer ${token}`)
        .send(i === 0 ? { note: 'Same problem on my street.' } : {});
      expect(res.status).toBe(201);
    }

    const issue = await request(app).get(`/api/v1/issues/${created.body.issue.slug}`).expect(200);
    expect(issue.body.issue.status).toBe('COMMUNITY_VERIFIED');
    expect(issue.body.issue.counters.confirmations).toBe(10);

    const tl = await request(app).get(`/api/v1/issues/${issueId}/timeline?limit=50`).expect(200);
    const types = tl.body.events.map((e: { eventType: string }) => e.eventType);
    expect(types).toContain('CONFIRMATION_MILESTONE');
    expect(types).toContain('STATUS_CHANGED');
    const status = tl.body.events.find((e: { eventType: string }) => e.eventType === 'STATUS_CHANGED');
    expect(status.payload).toMatchObject({ from: 'REPORTED', to: 'COMMUNITY_VERIFIED' });
    // §7.6: seq strictly monotonic from 1.
    const seqs = tl.body.events.map((e: { seq: number }) => e.seq);
    expect(seqs).toEqual(Array.from({ length: seqs.length }, (_, i) => i + 1));
  });

  it('rejects double-confirm and author self-confirm', async () => {
    const { token: author } = await createTestUser();
    const created = await post(author, { ...baseIssue(), location: { geoUnitId: geo.wardId.toString() } });
    const issueId = created.body.issue.id as string;

    const self = await request(app)
      .post(`/api/v1/issues/${issueId}/confirm`)
      .set('Authorization', `Bearer ${author}`);
    expect(self.status).toBe(409);
    expect(self.body.error.code).toBe('SELF_CONFIRM');

    const { token } = await createTestUser();
    await request(app).post(`/api/v1/issues/${issueId}/confirm`).set('Authorization', `Bearer ${token}`).expect(201);
    const again = await request(app).post(`/api/v1/issues/${issueId}/confirm`).set('Authorization', `Bearer ${token}`);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ALREADY_CONFIRMED');
  });
});

describe('edit rules & listing', () => {
  it('lets the author edit within 24h, blocks others', async () => {
    const { token: author } = await createTestUser();
    const created = await post(author, { ...baseIssue(), location: { geoUnitId: geo.wardId.toString() } });
    const id = created.body.issue.id as string;

    await request(app)
      .patch(`/api/v1/issues/${id}`)
      .set('Authorization', `Bearer ${author}`)
      .send({ description: 'An updated, clearer description of the same civic problem for everyone.' })
      .expect(200);

    const { token: stranger } = await createTestUser();
    const denied = await request(app)
      .patch(`/api/v1/issues/${id}`)
      .set('Authorization', `Bearer ${stranger}`)
      .send({ title: 'Hijacked title attempt goes here' });
    expect(denied.status).toBe(403);
  });

  it('filters by scope and geoUnitId', async () => {
    const national = await request(app).get('/api/v1/issues?scope=national').expect(200);
    expect(national.body.issues.every((i: { scope: string }) => i.scope === 'national')).toBe(true);

    const ward = await request(app).get(`/api/v1/issues?geoUnitId=${geo.wardId.toString()}`).expect(200);
    expect(ward.body.issues.length).toBeGreaterThan(0);
  });

  it('search finds issues by text', async () => {
    const res = await request(app).get('/api/v1/search?q=streetlights').expect(200);
    expect(res.body.results.length).toBeGreaterThan(0);
    expect(res.body.results[0].title.toLowerCase()).toContain('streetlights');
  });
});
