import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { startTestDb, stopTestDb } from '../../test/db.js';
import { seedGeoFixture, type GeoFixture } from '../../test/fixtures.js';
import { createApp } from '../../app.js';

let app: Express;
let geo: GeoFixture;

beforeAll(async () => {
  await startTestDb();
  app = createApp();
  geo = await seedGeoFixture();
});
afterAll(stopTestDb);

describe('GET /geo/resolve (§12.5)', () => {
  it('returns the full ward → zone → city → state → country ancestry', async () => {
    const res = await request(app)
      .get(`/api/v1/geo/resolve?lat=${geo.insideWard.lat}&lng=${geo.insideWard.lng}`)
      .expect(200);
    expect(res.body.ancestry.map((u: { level: string }) => u.level)).toEqual([
      'ward',
      'zone',
      'city',
      'state',
      'country',
    ]);
    expect(res.body.ancestry[0].name).toBe('Testville');
    expect(res.body.ancestry[4].code).toBe('IN');
  });

  it('404s for a point outside all seeded ward boundaries', async () => {
    const res = await request(app).get('/api/v1/geo/resolve?lat=28.6&lng=77.2');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NO_WARD_MATCH');
  });

  it('validates coordinates', async () => {
    const res = await request(app).get('/api/v1/geo/resolve?lat=999&lng=0');
    expect(res.status).toBe(400);
  });
});

describe('GET /geo/units', () => {
  it('browses the hierarchy by level and parent', async () => {
    const states = await request(app).get('/api/v1/geo/units?level=state').expect(200);
    expect(states.body.units).toHaveLength(1);
    const children = await request(app)
      .get(`/api/v1/geo/units?parentId=${geo.cityId.toString()}`)
      .expect(200);
    expect(children.body.units[0].level).toBe('zone');
    // Stats are public aggregates only.
    expect(children.body.units[0].stats).toEqual({ registeredUsers: 0, l2Users: 0, activeUsers30d: 0 });
  });
});
