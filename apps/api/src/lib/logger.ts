import pino from 'pino';
import { env, isProd, isTest } from '../config/env.js';

/**
 * §8.7: logs must never contain phone numbers, OTPs, emails, tokens, vote
 * choices, or precise coordinates. Redaction paths cover both top-level and
 * request-body positions; a dedicated redaction test lands in M6.
 */
export const REDACT_PATHS = [
  'phone',
  '*.phone',
  'otp',
  '*.otp',
  'email',
  '*.email',
  'choice',
  '*.choice',
  'token',
  '*.token',
  'accessToken',
  '*.accessToken',
  'refreshToken',
  '*.refreshToken',
  'coordinates',
  '*.coordinates',
  'req.headers.authorization',
  'req.headers.cookie',
  'req.body.phone',
  'req.body.otp',
  'req.body.email',
  'req.body.choice',
];

export const logger = pino({
  level: isTest ? 'silent' : isProd ? 'info' : 'debug',
  redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
  transport:
    !isProd && !isTest
      ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:HH:MM:ss' } }
      : undefined,
  base: { env: env.NODE_ENV },
});
