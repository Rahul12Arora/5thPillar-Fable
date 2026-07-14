import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { startTestDb, stopTestDb } from '../../test/db.js';
import { createTestUser, seedGeoFixture, type GeoFixture } from '../../test/fixtures.js';
import { createApp } from '../../app.js';

let app: Express;
let geo: GeoFixture;

beforeAll(async () => {
  await startTestDb();
  app = createApp();
  geo = await seedGeoFixture();
});
afterAll(stopTestDb);

describe('public profile (§8.4)', () => {
  it('exposes ONLY handle, avatar, credibility, coarse location, counts', async () => {
    const { user } = await createTestUser();
    const res = await request(app).get(`/api/v1/users/${user.handle}`).expect(200);
    expect(Object.keys(res.body.user).sort()).toEqual(
      ['avatarSeed', 'contributions', 'credibilityLevel', 'handle', 'joinedAt', 'locationName'].sort(),
    );
    const raw = JSON.stringify(res.body).toLowerCase();
    expect(raw).not.toContain('phone');
    expect(raw).not.toContain('email');
    expect(raw).not.toContain('credibilityscore');
  });
});

describe('pseudonym rename', () => {
  it('renames once, then enforces the 30-day cooldown', async () => {
    const { token } = await createTestUser();
    await request(app)
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ handle: 'FreshHandle_1' })
      .expect(200);

    const again = await request(app)
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ handle: 'FreshHandle_2' });
    expect(again.status).toBe(429);
    expect(again.body.error.code).toBe('RENAME_COOLDOWN');
  });

  it('rejects a taken handle', async () => {
    const { user: existing } = await createTestUser();
    const { token } = await createTestUser();
    const res = await request(app)
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ handle: existing.handle });
    expect(res.status).toBe(409);
  });
});

describe('optional declared location (§3 Decision 8)', () => {
  it('sets location by geoUnitId, then enforces the 90-day cooldown', async () => {
    const { token } = await createTestUser();
    const set = await request(app)
      .post('/api/v1/users/me/location')
      .set('Authorization', `Bearer ${token}`)
      .send({ geoUnitId: geo.wardId.toString() })
      .expect(200);
    expect(set.body.user.location.level).toBe('ward');
    expect(set.body.user.location.name).toBe('Testville');

    const change = await request(app)
      .post('/api/v1/users/me/location')
      .set('Authorization', `Bearer ${token}`)
      .send({ geoUnitId: geo.cityId.toString() });
    expect(change.status).toBe(429);
    expect(change.body.error.code).toBe('LOCATION_COOLDOWN');
  });

  it('sets location by lat/lng via ward resolution', async () => {
    const { token } = await createTestUser();
    const res = await request(app)
      .post('/api/v1/users/me/location')
      .set('Authorization', `Bearer ${token}`)
      .send(geo.insideWard)
      .expect(200);
    expect(res.body.user.location.level).toBe('ward');
  });

  it('rejects the country unit — national participation needs no location', async () => {
    const { token } = await createTestUser();
    const res = await request(app)
      .post('/api/v1/users/me/location')
      .set('Authorization', `Bearer ${token}`)
      .send({ geoUnitId: geo.countryId.toString() });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_LOCATION_LEVEL');
  });

  it('unsets location (user stays a valid national voter)', async () => {
    const { user, token } = await createTestUser();
    await request(app)
      .post('/api/v1/users/me/location')
      .set('Authorization', `Bearer ${token}`)
      .send({ geoUnitId: geo.zoneId.toString() })
      .expect(200);
    const res = await request(app)
      .delete('/api/v1/users/me/location')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body.user.location).toBeNull();
    expect(res.body.user.verificationTier).toBe('L1');
    expect(user.phoneCountry).toBe('IN');
  });
});
