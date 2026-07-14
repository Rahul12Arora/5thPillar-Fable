import type { CookieOptions, Request, Response } from 'express';
import { isProd } from '../../config/env.js';
import { sha256 } from '../../lib/crypto.js';
import { AppError } from '../../middleware/error.js';
import { locationNameOf, toMe } from '../users/service.js';
import {
  attachEmail,
  requestOtp,
  revokeRefreshToken,
  rotateRefreshToken,
  verifyEmail,
  verifyOtp,
} from './service.js';
import { emailAttachSchema, emailVerifySchema, otpRequestSchema, otpVerifySchema } from './validation.js';

export const REFRESH_COOKIE = 'fp_refresh';

/** §11: httpOnly, SameSite=strict, secure; scoped to the auth routes. */
const cookieOptions: CookieOptions = {
  httpOnly: true,
  sameSite: 'strict',
  secure: isProd,
  path: '/api/v1/auth',
  maxAge: 30 * 24 * 60 * 60 * 1000,
};

function requestCtx(req: Request): { ipHash: string; userAgentHash: string } {
  return {
    ipHash: sha256(req.ip ?? 'unknown'),
    userAgentHash: sha256(req.headers['user-agent'] ?? 'unknown'),
  };
}

export async function otpRequestHandler(req: Request, res: Response): Promise<void> {
  const { phone } = otpRequestSchema.parse(req.body);
  await requestOtp(phone, sha256(req.ip ?? 'unknown'));
  res.json({ ok: true, message: 'If the number is valid, a code has been sent' });
}

export async function otpVerifyHandler(req: Request, res: Response): Promise<void> {
  const { phone, otp } = otpVerifySchema.parse(req.body);
  const session = await verifyOtp(phone, otp, requestCtx(req));
  res.cookie(REFRESH_COOKIE, session.refreshToken, cookieOptions);
  res.status(session.isNewUser ? 201 : 200).json({
    accessToken: session.accessToken,
    isNewUser: session.isNewUser,
    user: toMe(session.user, await locationNameOf(session.user)),
  });
}

export async function refreshHandler(req: Request, res: Response): Promise<void> {
  const presented = (req.cookies as Record<string, string | undefined>)[REFRESH_COOKIE];
  if (!presented) throw new AppError(401, 'REFRESH_MISSING', 'No refresh token cookie');
  const session = await rotateRefreshToken(presented, requestCtx(req));
  res.cookie(REFRESH_COOKIE, session.refreshToken, cookieOptions);
  res.json({ accessToken: session.accessToken });
}

export async function logoutHandler(req: Request, res: Response): Promise<void> {
  const presented = (req.cookies as Record<string, string | undefined>)[REFRESH_COOKIE];
  if (presented) await revokeRefreshToken(presented);
  res.clearCookie(REFRESH_COOKIE, { path: cookieOptions.path });
  res.json({ ok: true });
}

export async function emailAttachHandler(req: Request, res: Response): Promise<void> {
  const { email } = emailAttachSchema.parse(req.body);
  await attachEmail(req.user!.id, email);
  res.json({ ok: true, message: 'Verification email sent' });
}

export async function emailVerifyHandler(req: Request, res: Response): Promise<void> {
  const { token } = emailVerifySchema.parse(req.body);
  await verifyEmail(req.user!.id, token);
  res.json({ ok: true });
}
