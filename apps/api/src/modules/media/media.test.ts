import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import type { Express } from 'express';
import { startTestDb, stopTestDb } from '../../test/db.js';
import { createTestUser, seedGeoFixture, type GeoFixture } from '../../test/fixtures.js';
import { seedCategories } from '../../scripts/seed-demo.js';
import { createApp } from '../../app.js';
import { memoryStorage } from '../../lib/storage.js';
import { Category } from '../issues/model.js';
import { classifyGeoMatch } from './processor.js';
import { Media } from './model.js';

let app: Express;
let geo: GeoFixture;
let categoryId: string;

beforeAll(async () => {
  await startTestDb();
  app = createApp();
  geo = await seedGeoFixture();
  await seedCategories();
  categoryId = (await Category.findOne({ key: 'civic_infrastructure' }))!.id as string;
});
afterAll(stopTestDb);

describe('presign validation (§6 media)', () => {
  it('rejects disallowed mimes and oversized files', async () => {
    const { token } = await createTestUser();
    const badMime = await request(app)
      .post('/api/v1/media/presign')
      .set('Authorization', `Bearer ${token}`)
      .send({ mime: 'application/pdf', bytes: 1000 });
    expect(badMime.status).toBe(400);

    const tooBig = await request(app)
      .post('/api/v1/media/presign')
      .set('Authorization', `Bearer ${token}`)
      .send({ mime: 'image/jpeg', bytes: 11 * 1024 * 1024 });
    expect(tooBig.status).toBe(413);
  });

  it('returns a scoped key and URL for a valid request', async () => {
    const { token, user } = await createTestUser();
    const res = await request(app)
      .post('/api/v1/media/presign')
      .set('Authorization', `Bearer ${token}`)
      .send({ mime: 'image/png', bytes: 5000 })
      .expect(200);
    expect(res.body.key).toMatch(new RegExp(`^uploads/${user.id}/`));
    expect(res.body.url).toBeTruthy();
  });
});

describe('complete → process pipeline', () => {
  it('creates the doc, sanitizes, thumbs, computes geoMatch, and hits the timeline', async () => {
    const { token: authorToken } = await createTestUser();
    const issueRes = await request(app)
      .post('/api/v1/issues')
      .set('Authorization', `Bearer ${authorToken}`)
      .send({
        title: 'Evidence pipeline test issue title',
        description: 'A long enough description for the evidence pipeline test issue to pass validation.',
        categoryId,
        location: { geoUnitId: geo.wardId.toString() },
      })
      .expect(201);
    const issueId = issueRes.body.issue.id as string;

    const { token, user } = await createTestUser();
    const presign = await request(app)
      .post('/api/v1/media/presign')
      .set('Authorization', `Bearer ${token}`)
      .send({ mime: 'image/png', bytes: 5000 })
      .expect(200);

    // Simulate the browser PUT to the presigned URL.
    const png = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#c00' } })
      .png()
      .toBuffer();
    await memoryStorage.put(presign.body.key, png, 'image/png');

    const complete = await request(app)
      .post('/api/v1/media/complete')
      .set('Authorization', `Bearer ${token}`)
      .send({ s3Key: presign.body.key, issueId })
      .expect(201);
    expect(complete.body.media.kind).toBe('image');
    // Test queue runs inline, so processing already happened.
    const media = await Media.findById(complete.body.media.id);
    expect(media!.processedAt).not.toBeNull();
    expect(media!.geoMatch).toBe('no_gps'); // generated PNG carries no EXIF GPS
    expect(media!.thumbKey).toBeTruthy();
    expect(memoryStorage.objects.has(media!.thumbKey!)).toBe(true);
    expect(media!.ownerId.toString()).toBe(user.id);

    const issue = await request(app).get(`/api/v1/issues/${issueRes.body.issue.slug}`).expect(200);
    expect(issue.body.issue.counters.evidenceCount).toBe(1);

    const tl = await request(app).get(`/api/v1/issues/${issueId}/timeline`).expect(200);
    const evidence = tl.body.events.find((e: { eventType: string }) => e.eventType === 'EVIDENCE_ADDED');
    expect(evidence.payload).toMatchObject({ kind: 'image', geoMatch: 'no_gps' });
  });

  it('rejects completing someone else’s key or a missing object', async () => {
    const { token } = await createTestUser();
    const foreign = await request(app)
      .post('/api/v1/media/complete')
      .set('Authorization', `Bearer ${token}`)
      .send({ s3Key: 'uploads/000000000000000000000000/steal.png' });
    expect(foreign.status).toBe(403);

    const { token: t2, user: u2 } = await createTestUser();
    const missing = await request(app)
      .post('/api/v1/media/complete')
      .set('Authorization', `Bearer ${t2}`)
      .send({ s3Key: `uploads/${u2.id}/nope.png` });
    expect(missing.status).toBe(404);
  });

  it('re-validates content by magic number, not claimed mime', async () => {
    const { token, user } = await createTestUser();
    const key = `uploads/${user.id}/fake.png`;
    await memoryStorage.put(key, Buffer.from('#!/bin/sh\necho pwned'), 'image/png');
    const res = await request(app)
      .post('/api/v1/media/complete')
      .set('Authorization', `Bearer ${token}`)
      .send({ s3Key: key });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MIME_NOT_ALLOWED');
  });
});

describe('geoMatch classification (§5.14)', () => {
  it('classifies inside_scope / mismatch / no_gps', async () => {
    const inside: [number, number] = [geo.insideWard.lng, geo.insideWard.lat];
    const farAway: [number, number] = [72.8, 19.0]; // Mumbai-ish
    const wardId = geo.wardId.toString();

    expect(await classifyGeoMatch(inside, wardId)).toBe('inside_scope');
    expect(await classifyGeoMatch(farAway, wardId)).toBe('mismatch');
    expect(await classifyGeoMatch(null, wardId)).toBe('no_gps');
    expect(await classifyGeoMatch(inside, null)).toBe('no_gps'); // national/unattached
  });
});
