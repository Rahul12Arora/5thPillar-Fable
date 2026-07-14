import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import type { UserRole, VerificationTier } from '@fifth-pillar/shared';
import { env } from '../config/env.js';
import { touchLastActive } from '../modules/users/service.js';
import { AppError } from './error.js';

export interface AuthUser {
  id: string;
  roles: UserRole[];
  tier: VerificationTier;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export interface AccessTokenPayload {
  sub: string;
  roles: UserRole[];
  tier: VerificationTier;
}

export function signAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign({ roles: payload.roles, tier: payload.tier }, env.JWT_ACCESS_SECRET, {
    subject: payload.sub,
    expiresIn: env.JWT_ACCESS_TTL as jwt.SignOptions['expiresIn'],
  });
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    next(new AppError(401, 'UNAUTHENTICATED', 'Missing bearer token'));
    return;
  }
  try {
    const decoded = jwt.verify(header.slice(7), env.JWT_ACCESS_SECRET) as jwt.JwtPayload &
      Omit<AccessTokenPayload, 'sub'>;
    req.user = { id: decoded.sub as string, roles: decoded.roles, tier: decoded.tier };
    touchLastActive(req.user.id); // feeds activeUsers30d (§7.3), throttled + non-blocking
    next();
  } catch {
    next(new AppError(401, 'UNAUTHENTICATED', 'Invalid or expired token'));
  }
};

/** Attaches req.user when a valid token is present; never rejects. */
export const optionalAuth: RequestHandler = (req, _res, next) => {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    try {
      const decoded = jwt.verify(header.slice(7), env.JWT_ACCESS_SECRET) as jwt.JwtPayload &
        Omit<AccessTokenPayload, 'sub'>;
      req.user = { id: decoded.sub as string, roles: decoded.roles, tier: decoded.tier };
      touchLastActive(req.user.id);
    } catch {
      /* anonymous */
    }
  }
  next();
};

export function requireRole(role: UserRole): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) return next(new AppError(401, 'UNAUTHENTICATED', 'Login required'));
    if (!req.user.roles.includes(role) && !req.user.roles.includes('admin')) {
      return next(new AppError(403, 'FORBIDDEN', `Requires ${role} role`));
    }
    next();
  };
}

const TIER_ORDER: VerificationTier[] = ['L0', 'L1', 'L2'];

export function requireTier(min: VerificationTier): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) return next(new AppError(401, 'UNAUTHENTICATED', 'Login required'));
    if (TIER_ORDER.indexOf(req.user.tier) < TIER_ORDER.indexOf(min)) {
      return next(new AppError(403, 'TIER_TOO_LOW', `Requires verification tier ${min}`));
    }
    next();
  };
}
