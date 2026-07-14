import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { rateLimit } from '../../middleware/rate-limit.js';
import {
  emailAttachHandler,
  emailVerifyHandler,
  logoutHandler,
  otpRequestHandler,
  otpVerifyHandler,
  refreshHandler,
} from './controller.js';

export const authRoutes: Router = Router();

// Per-phone/hour limits live in the service; this IP window slows brute force.
authRoutes.post('/auth/otp/request', rateLimit({ name: 'otp_req_ip', limit: 20, windowSec: 3600 }), otpRequestHandler);
authRoutes.post('/auth/otp/verify', rateLimit({ name: 'otp_verify_ip', limit: 30, windowSec: 3600 }), otpVerifyHandler);
authRoutes.post('/auth/refresh', refreshHandler);
authRoutes.post('/auth/logout', logoutHandler);
authRoutes.post('/auth/email/attach', requireAuth, emailAttachHandler);
authRoutes.post('/auth/email/verify', requireAuth, emailVerifyHandler);
