import jwt from 'jsonwebtoken';
import { PHONE_COUNTRY_ALLOW_LIST } from '@fifth-pillar/shared';
import { env } from '../../config/env.js';
import {
  encryptPhone,
  hashOtp,
  hashPhone,
  generateOtp,
  phoneCountryOf,
  randomToken,
  sha256,
} from '../../lib/crypto.js';
import { sendMail } from '../../lib/mailer.js';
import { AppError } from '../../middleware/error.js';
import { consumeLimit } from '../../middleware/rate-limit.js';
import { signAccessToken } from '../../middleware/auth.js';
import { createL1User, findByPhoneHash, findById } from '../users/service.js';
import type { UserDoc } from '../users/model.js';
import { OtpChallenge, RefreshToken } from './model.js';
import { getSmsProvider } from './sms.js';

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

function ttlToMs(ttl: string): number {
  const m = /^(\d+)([smhd])$/.exec(ttl);
  if (!m) throw new Error(`Invalid TTL: ${ttl}`);
  const mult = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[m[2] as 's' | 'm' | 'h' | 'd'];
  return Number(m[1]) * mult;
}

function assertInCountry(phoneE164: string): string {
  const country = phoneCountryOf(phoneE164);
  if (!(PHONE_COUNTRY_ALLOW_LIST as readonly string[]).includes(country)) {
    throw new AppError(403, 'PHONE_COUNTRY_NOT_ALLOWED', 'Only in-country (+91) phone numbers can register in Phase 1');
  }
  return country;
}

// ── OTP flow ─────────────────────────────────────────────────────────────────

/** §6: Redis limits — 3/phone/hour, 10/IP/hour. In-country prefix gate. */
export async function requestOtp(phoneE164: string, ipHash: string): Promise<void> {
  assertInCountry(phoneE164);
  const phoneHash = hashPhone(phoneE164);

  if (!(await consumeLimit('otp_phone', phoneHash, 3, 3600))) {
    throw new AppError(429, 'OTP_RATE_LIMITED', 'Too many OTP requests for this number — try again later');
  }
  if (!(await consumeLimit('otp_ip', ipHash, 10, 3600))) {
    throw new AppError(429, 'OTP_RATE_LIMITED', 'Too many OTP requests from this network — try again later');
  }

  const existing = await findByPhoneHash(phoneHash);
  const otp = generateOtp();
  await OtpChallenge.create({
    phoneHash,
    otpHash: hashOtp(otp),
    purpose: existing ? 'login' : 'signup',
    expiresAt: new Date(Date.now() + OTP_TTL_MS),
  });
  await getSmsProvider().sendOtp(phoneE164, otp);
}

export interface AuthSession {
  user: UserDoc;
  accessToken: string;
  refreshToken: string;
  isNewUser: boolean;
}

/** Verifies the OTP, creating an L1 account on first login (§6 otp/verify). */
export async function verifyOtp(
  phoneE164: string,
  otp: string,
  ctx: { ipHash: string; userAgentHash: string },
): Promise<AuthSession> {
  const country = assertInCountry(phoneE164);
  const phoneHash = hashPhone(phoneE164);

  const challenge = await OtpChallenge.findOne({
    phoneHash,
    consumedAt: null,
    purpose: { $in: ['signup', 'login'] },
    expiresAt: { $gt: new Date() },
  }).sort({ createdAt: -1 });

  if (!challenge) throw new AppError(400, 'OTP_INVALID', 'No active code — request a new one');
  if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
    throw new AppError(429, 'OTP_LOCKED', 'Too many wrong attempts — request a new code');
  }
  challenge.attempts += 1;
  if (challenge.otpHash !== hashOtp(otp)) {
    await challenge.save();
    throw new AppError(400, 'OTP_INVALID', 'Incorrect code');
  }
  challenge.consumedAt = new Date();
  await challenge.save();

  let user = await findByPhoneHash(phoneHash);
  const isNewUser = !user;
  if (!user) {
    user = await createL1User({
      phoneHash,
      phoneEncrypted: encryptPhone(phoneE164),
      phoneCountry: country,
    });
  }
  if (user.status !== 'active') {
    throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account is suspended');
  }

  const tokens = await issueTokens(user, ctx);
  return { user, ...tokens, isNewUser };
}

// ── Refresh rotation with family-reuse detection (§11) ──────────────────────

async function issueTokens(
  user: UserDoc,
  ctx: { ipHash: string; userAgentHash: string },
  familyId?: string,
): Promise<{ accessToken: string; refreshToken: string }> {
  const refreshToken = randomToken();
  await RefreshToken.create({
    userId: user.id,
    tokenHash: sha256(refreshToken),
    familyId: familyId ?? randomToken(16),
    expiresAt: new Date(Date.now() + ttlToMs(env.JWT_REFRESH_TTL)),
    ipHash: ctx.ipHash,
    userAgentHash: ctx.userAgentHash,
  });
  const accessToken = signAccessToken({
    sub: user.id as string,
    roles: user.roles,
    tier: user.verificationTier,
  });
  return { accessToken, refreshToken };
}

export async function rotateRefreshToken(
  presented: string,
  ctx: { ipHash: string; userAgentHash: string },
): Promise<AuthSession> {
  const doc = await RefreshToken.findOne({ tokenHash: sha256(presented) });
  if (!doc || doc.expiresAt.getTime() < Date.now()) {
    throw new AppError(401, 'REFRESH_INVALID', 'Invalid refresh token');
  }
  if (doc.revokedAt) {
    // Reuse of a rotated token ⇒ the family is compromised. Kill it all.
    await RefreshToken.updateMany(
      { familyId: doc.familyId, revokedAt: null },
      { revokedAt: new Date() },
    );
    throw new AppError(401, 'REFRESH_REUSED', 'Token reuse detected — session revoked, log in again');
  }
  doc.revokedAt = new Date();
  await doc.save();

  const user = await findById(doc.userId.toString());
  const tokens = await issueTokens(user, ctx, doc.familyId);
  return { user, ...tokens, isNewUser: false };
}

export async function revokeRefreshToken(presented: string): Promise<void> {
  await RefreshToken.updateOne({ tokenHash: sha256(presented) }, { revokedAt: new Date() });
}

/** Account deletion / suspension: kill every session (§8.8). */
export async function revokeAllRefreshTokensForUser(userId: string): Promise<void> {
  await RefreshToken.updateMany({ userId, revokedAt: null }, { revokedAt: new Date() });
}

// ── Optional email (for digests) ─────────────────────────────────────────────

export async function attachEmail(userId: string, email: string): Promise<void> {
  const user = await findById(userId);
  user.email = email;
  user.emailVerifiedAt = null;
  try {
    await user.save();
  } catch (err) {
    if ((err as { code?: number }).code === 11000) {
      throw new AppError(409, 'EMAIL_TAKEN', 'That email is already attached to another account');
    }
    throw err;
  }
  const token = jwt.sign({ purpose: 'email_verify', email }, env.JWT_ACCESS_SECRET, {
    subject: userId,
    expiresIn: '24h',
  });
  await sendMail({
    to: email,
    subject: 'Verify your email — Fifth Pillar',
    text: `Confirm this email for your Fifth Pillar account by submitting this code: ${token}`,
  });
}

export async function verifyEmail(userId: string, token: string): Promise<void> {
  let decoded: jwt.JwtPayload;
  try {
    decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as jwt.JwtPayload;
  } catch {
    throw new AppError(400, 'EMAIL_TOKEN_INVALID', 'Invalid or expired verification token');
  }
  if (decoded.purpose !== 'email_verify' || decoded.sub !== userId) {
    throw new AppError(400, 'EMAIL_TOKEN_INVALID', 'Invalid or expired verification token');
  }
  const user = await findById(userId);
  if (user.email !== decoded.email) {
    throw new AppError(400, 'EMAIL_TOKEN_INVALID', 'Token does not match the attached email');
  }
  user.emailVerifiedAt = new Date();
  await user.save();
}
