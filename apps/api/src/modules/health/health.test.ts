import { describe, expect, it } from 'vitest';
import request from 'supertest';

process.env.NODE_ENV = 'test';

const { createApp } = await import('../../app.js');

describe('health endpoints', () => {
  const app = createApp();

  it('GET /api/v1/health returns ok', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('GET /api/v1/health/ready reports degraded without dependencies', async () => {
    const res = await request(app).get('/api/v1/health/ready');
    expect([200, 503]).toContain(res.status);
    expect(res.body).toHaveProperty('mongo');
    expect(res.body).toHaveProperty('redis');
  });

  it('unknown routes return a stable 404 shape with no stack trace', async () => {
    const res = await request(app).get('/api/v1/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(JSON.stringify(res.body)).not.toContain('stack');
  });
});
