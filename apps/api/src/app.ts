import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import { API_PREFIX } from '@fifth-pillar/shared';
import { env, isTest } from './config/env.js';
import { logger } from './lib/logger.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { rateLimit } from './middleware/rate-limit.js';
import { healthRoutes } from './modules/health/routes.js';
import { authRoutes } from './modules/auth/routes.js';
import { usersRoutes } from './modules/users/routes.js';
import { geoRoutes } from './modules/geo/routes.js';
import { issuesRoutes } from './modules/issues/routes.js';
import { registerIssueListeners } from './modules/issues/listeners.js';
import { timelineRoutes } from './modules/timeline/routes.js';
import { registerTimelineListeners } from './modules/timeline/listeners.js';
import { mediaRoutes } from './modules/media/routes.js';
import { registerMediaProcessor } from './modules/media/processor.js';
import { searchRoutes } from './modules/search/routes.js';
import { pollsRoutes } from './modules/polls/routes.js';
import { registerPollListeners } from './modules/polls/listeners.js';
import { registerPollJobs } from './modules/polls/closing.js';
import { analyticsRoutes } from './modules/analytics/routes.js';
import { commentsRoutes } from './modules/comments/routes.js';
import { followsRoutes } from './modules/follows/routes.js';
import { notificationsRoutes } from './modules/notifications/routes.js';
import { registerNotificationListeners } from './modules/notifications/listeners.js';
import { registerReminderJobs } from './modules/notifications/jobs.js';
import { registerDigestJobs } from './modules/notifications/digests.js';
import { registerTrendingJob } from './modules/issues/trending.js';
import { moderationRoutes } from './modules/moderation/routes.js';
import { registerIntegrityJobs } from './modules/moderation/velocity.js';
import { adminRoutes } from './modules/admin/routes.js';
import { registerUserListeners } from './modules/users/listeners.js';

/**
 * Stateless Express app (§4): JWT auth only, no sessions, no local state.
 * Modules mount under /api/v1; cross-module calls go through the event bus,
 * never direct model imports.
 */
export function createApp(): Express {
  // Cross-module subscriptions + queue processors (idempotent registration).
  registerTimelineListeners();
  registerIssueListeners();
  registerMediaProcessor();
  registerPollListeners();
  registerPollJobs();
  registerNotificationListeners();
  registerReminderJobs();
  registerDigestJobs();
  registerTrendingJob();
  registerIntegrityJobs();
  registerUserListeners();

  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: env.WEB_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  if (!isTest) app.use(pinoHttp({ logger }));

  app.use(API_PREFIX, healthRoutes);
  // §7.4 global limit: 100 req/min (keyed by salted IP hash pre-auth).
  app.use(API_PREFIX, rateLimit({ name: 'global', limit: 100, windowSec: 60 }));
  app.use(API_PREFIX, authRoutes);
  app.use(API_PREFIX, usersRoutes);
  app.use(API_PREFIX, geoRoutes);
  app.use(API_PREFIX, timelineRoutes); // before issuesRoutes: /issues/:id/timeline vs /issues/:slug
  app.use(API_PREFIX, pollsRoutes); // before issuesRoutes: /issues/:id/polls vs /issues/:slug
  app.use(API_PREFIX, issuesRoutes);
  app.use(API_PREFIX, mediaRoutes);
  app.use(API_PREFIX, searchRoutes);
  app.use(API_PREFIX, analyticsRoutes);
  app.use(API_PREFIX, commentsRoutes);
  app.use(API_PREFIX, followsRoutes);
  app.use(API_PREFIX, notificationsRoutes);
  app.use(API_PREFIX, moderationRoutes);
  app.use(API_PREFIX, adminRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
