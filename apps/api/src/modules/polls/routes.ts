import { Router } from 'express';
import { z } from 'zod';
import { optionalAuth, requireAuth, requireRole, requireTier } from '../../middleware/auth.js';
import { rateLimit } from '../../middleware/rate-limit.js';
import {
  castVoteHandler,
  createPollHandler,
  getPollHandler,
  listIssuePollsHandler,
  myVoteHandler,
} from './controller.js';
import { closingSoonForUser } from './service.js';

export const pollsRoutes: Router = Router();

/** §9 /me: "polls closing this week" — personalized when authenticated. */
pollsRoutes.get('/polls/closing-soon', optionalAuth, async (req, res) => {
  const days = z.coerce.number().int().min(1).max(30).default(7).parse(req.query.days ?? 7);
  res.json({ polls: await closingSoonForUser(req.user?.id ?? null, days) });
});

pollsRoutes.post('/issues/:id/polls', requireAuth, requireRole('moderator'), createPollHandler);
pollsRoutes.get('/issues/:id/polls', listIssuePollsHandler);
pollsRoutes.get('/polls/:id', getPollHandler);
pollsRoutes.post(
  '/polls/:id/votes',
  requireAuth,
  requireTier('L1'),
  rateLimit({ name: 'vote_cast', limit: 30, windowSec: 3600, keyFn: (req) => req.user?.id ?? 'anon' }),
  castVoteHandler,
);
pollsRoutes.get('/polls/:id/my-vote', requireAuth, myVoteHandler);
