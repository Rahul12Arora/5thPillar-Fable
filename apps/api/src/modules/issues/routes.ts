import { Router } from 'express';
import { requireAuth, requireTier } from '../../middleware/auth.js';
import { rateLimit } from '../../middleware/rate-limit.js';
import {
  confirmIssueHandler,
  createIssueHandler,
  getIssueHandler,
  listIssuesHandler,
  listCategoriesHandler,
  updateIssueHandler,
} from './controller.js';

export const issuesRoutes: Router = Router();

issuesRoutes.get('/categories', listCategoriesHandler);

issuesRoutes.post(
  '/issues',
  requireAuth,
  requireTier('L1'),
  // §7.4: stricter write limits for new users are enforced per-user here.
  rateLimit({ name: 'issue_create', limit: 5, windowSec: 86_400, keyFn: (req) => req.user?.id ?? 'anon' }),
  createIssueHandler,
);
issuesRoutes.get('/issues', listIssuesHandler);
issuesRoutes.get('/issues/:slug', getIssueHandler);
issuesRoutes.patch('/issues/:id', requireAuth, updateIssueHandler);
issuesRoutes.post('/issues/:id/confirm', requireAuth, requireTier('L1'), confirmIssueHandler);
