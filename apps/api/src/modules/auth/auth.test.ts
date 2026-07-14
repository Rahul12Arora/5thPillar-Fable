import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { startTestDb, stopTestDb } from '../../test/db.js';
import { createApp } from '../../app.js';
import { mockSms } from './sms.js';
import { sentMail } from '../../lib/mailer.js';

let app: Express;

beforeAll(async () => {
  await startTestDb();
  app = createApp();
});
afterAll(stopTestDb);

async function signup(phone: string) {
  await request(app).post('/api/v1/auth/otp/request').send({ phone }).expect(200);
  const otp = mockSms.sent.get(phone)!;
  return request(app).post('/api/v1/auth/otp/verify').send({ phone, otp });
}

describe('OTP signup & login', () => {
  const phone = '+919876543210';

  it('creates an L1 user on first verify — a valid national voter with no location', async () => {
    const res = await signup(phone);
    expect(res.status).toBe(201);
    expect(res.body.isNewUser).toBe(true);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.user.verificationTier).toBe('L1');
    expect(res.body.user.location).toBeNull();
    expect(res.body.user.handle).toMatch(/^[A-Za-z]+_\d{4}$/);
    // §8.2: no phone data in any API response.
    expect(JSON.stringify(res.body).toLowerCase()).not.toContain('phone');
    expect(JSON.stringify(res.body)).not.toContain('9876543210');
  });

  it('logs the same user in on second verify', async () => {
    const res = await signup(phone);
    expect(res.status).toBe(200);
    expect(res.body.isNewUser).toBe(false);
  });

  it('rejects a wrong OTP', async () => {
    await request(app).post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const res = await request(app).post('/api/v1/auth/otp/verify').send({ phone, otp: '000001' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('OTP_INVALID');
  });

  it('rejects out-of-country prefixes at the gate (§3 Decision 1)', async () => {
    const res = await request(app).post('/api/v1/auth/otp/request').send({ phone: '+15551234567' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('PHONE_COUNTRY_NOT_ALLOWED');
  });

  it('rate limits OTP requests to 3 per phone per hour', async () => {
    const p = '+919812345678';
    for (let i = 0; i < 3; i++) {
      await request(app).post('/api/v1/auth/otp/request').send({ phone: p }).expect(200);
    }
    const res = await request(app).post('/api/v1/auth/otp/request').send({ phone: p });
    expect(res.status).toBe(429);
  });
});

describe('refresh rotation & family-reuse detection', () => {
  const phone = '+919811111111';

  function cookieOf(res: request.Response): string {
    const header = res.headers['set-cookie'] as unknown as string[];
    return header.find((c) => c.startsWith('fp_refresh='))!.split(';')[0]!;
  }

  it('rotates the refresh token and revokes the whole family on reuse', async () => {
    const login = await signup(phone);
    const cookieA = cookieOf(login);

    const r1 = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookieA).expect(200);
    expect(r1.body.accessToken).toBeTruthy();
    const cookieB = cookieOf(r1);

    // Replaying the rotated token = theft signal → 401 and family revoked.
    const replay = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookieA);
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('REFRESH_REUSED');

    const afterRevoke = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookieB);
    expect(afterRevoke.status).toBe(401);
  });

  it('logout revokes the presented token', async () => {
    const login = await signup(phone);
    const cookie = cookieOf(login);
    await request(app).post('/api/v1/auth/logout').set('Cookie', cookie).expect(200);
    const res = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
    expect(res.status).toBe(401);
  });
});

describe('optional email attach & verify', () => {
  it('attaches an email and verifies it via the mailed token', async () => {
    const login = await signup('+919822222222');
    const token = login.body.accessToken as string;

    await request(app)
      .post('/api/v1/auth/email/attach')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'citizen@example.com' })
      .expect(200);

    const mail = sentMail.at(-1)!;
    expect(mail.to).toBe('citizen@example.com');
    const verifyToken = mail.text.split('code: ')[1]!.trim();

    await request(app)
      .post('/api/v1/auth/email/verify')
      .set('Authorization', `Bearer ${token}`)
      .send({ token: verifyToken })
      .expect(200);

    const me = await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${token}`);
    expect(me.body.user.emailVerified).toBe(true);
  });
});
