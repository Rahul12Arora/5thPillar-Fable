import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { Writable } from 'node:stream';
import type { Express } from 'express';
import { startTestDb, stopTestDb } from './db.js';
import { createTestUser, seedGeoFixture, type GeoFixture } from './fixtures.js';
import { seedCategories } from '../scripts/seed-demo.js';
import { createApp } from '../app.js';
import { REDACT_PATHS } from '../lib/logger.js';
import { Category, Issue } from '../modules/issues/model.js';
import { createIssue } from '../modules/issues/service.js';
import { transitionIssue } from '../modules/issues/state-machine.js';
import { Poll } from '../modules/polls/model.js';
import { castVote, createPoll } from '../modules/polls/service.js';
import { sweepPolls } from '../modules/polls/closing.js';

let app: Express;
let geo: GeoFixture;
let categoryId: string;
const YESTERDAY = new Date(Date.now() - 86_400_000);

beforeAll(async () => {
  await startTestDb();
  app = createApp();
  geo = await seedGeoFixture();
  await seedCategories();
  categoryId = (await Category.findOne({ key: 'digital_rights' }))!.id as string;
});
afterAll(stopTestDb);

/** §12.6 / §8.7 — the privacy redaction suite. */
describe('log redaction (§8.7)', () => {
  it('redacts phone, otp, email, tokens, choice, coordinates, auth headers', () => {
    const lines: string[] = [];
    const capture = new Writable({
      write(chunk, _enc, cb) {
        lines.push(String(chunk));
        cb();
      },
    });
    const testLogger = pino({ redact: { paths: [...REDACT_PATHS], censor: '[REDACTED]' } }, capture);

    testLogger.info({
      phone: '+919876543210',
      otp: '123456',
      email: 'citizen@example.com',
      choice: '5',
      accessToken: 'jwt-token-value',
      coordinates: [77.6, 12.9],
      req: { headers: { authorization: 'Bearer secret', cookie: 'fp_refresh=abc' } },
      body: { phone: '+919876543210' },
    });

    const output = lines.join('');
    expect(output).not.toContain('+919876543210');
    expect(output).not.toContain('123456');
    expect(output).not.toContain('citizen@example.com');
    expect(output).not.toContain('jwt-token-value');
    expect(output).not.toContain('Bearer secret');
    expect(output).not.toContain('77.6');
    expect(output).toContain('[REDACTED]');
  });
});

describe('API responses (§8.2/§8.3/§8.4)', () => {
  it('no user-facing payload ever carries phone material', async () => {
    const { user, token } = await createTestUser();
    const me = await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${token}`).expect(200);
    const profile = await request(app).get(`/api/v1/users/${user.handle}`).expect(200);
    for (const body of [me.body, profile.body]) {
      const raw = JSON.stringify(body).toLowerCase();
      expect(raw).not.toContain('phone');
      expect(raw).not.toContain('credibilityscore'); // §7.5: level only, never raw numbers
    }
  });

  it('admin user listing exposes no phone or email (§8.2 — including admins)', async () => {
    const { token: admin } = await createTestUser({ roles: ['citizen', 'admin'] });
    await createTestUser(); // someone to list
    const res = await request(app).get('/api/v1/admin/users').set('Authorization', `Bearer ${admin}`).expect(200);
    const raw = JSON.stringify(res.body).toLowerCase();
    expect(res.body.users.length).toBeGreaterThan(0);
    expect(raw).not.toContain('phone');
    expect(raw).not.toContain('email');
  });

  it('poll payloads and timelines never pair a voter with a choice (§8.3)', async () => {
    const { user: author } = await createTestUser({ credibilityLevel: 'veteran' });
    const created = await createIssue(author.id as string, {
      title: 'Privacy sweep target issue for vote secrecy',
      description: 'This issue exists to verify that voter identity never leaks through any payload.',
      categoryId,
      force: true,
      location: { geoUnitId: geo.wardId.toString() },
    });
    if (!created.created) throw new Error('fixture collision');
    const issue = created.issue;
    await transitionIssue(issue, 'COMMUNITY_VERIFIED', { type: 'system', id: null });
    const poll = await createPoll(issue.id as string, null, {
      type: 'severity_scale',
      question: 'Privacy sweep severity poll question?',
    });

    const voterIds: string[] = [];
    for (let i = 0; i < 3; i++) {
      const { user } = await createTestUser({
        location: { geoUnitId: geo.wardId, level: 'ward', changedAt: YESTERDAY },
      });
      await castVote(poll.id as string, user.id as string, 3 + i, { ipHash: `privacy-${i}`, deviceFingerprintHash: null });
      voterIds.push(user.id as string);
    }

    // While open.
    const open = await request(app).get(`/api/v1/polls/${poll.id}`).expect(200);
    // After close (full snapshot on the public record).
    await Poll.updateOne({ _id: poll.id }, { endsAt: new Date(Date.now() - 1000) });
    await sweepPolls();
    const closed = await request(app).get(`/api/v1/polls/${poll.id}`).expect(200);
    const timeline = await request(app).get(`/api/v1/issues/${issue.id}/timeline?limit=50`).expect(200);

    for (const body of [open.body, closed.body, timeline.body]) {
      const raw = JSON.stringify(body);
      for (const voterId of voterIds) expect(raw).not.toContain(voterId);
      expect(raw).not.toContain('ipHash');
      expect(raw).not.toContain('integrity');
    }
    // Breadth is a count, never a region↔choice map (§8.3).
    const result = timeline.body.events.find((e: { eventType: string }) => e.eventType === 'POLL_RESULT');
    expect(result.payload.distinctRegions === null || typeof result.payload.distinctRegions === 'number').toBe(true);
  });

  it('public issue payloads do not expose the reporter id', async () => {
    const issues = await Issue.find({ deletedAt: null }).limit(1);
    if (issues.length === 0) return;
    const res = await request(app).get(`/api/v1/issues/${issues[0]!.slug}`).expect(200);
    expect(JSON.stringify(res.body)).not.toContain('createdBy');
  });
});
