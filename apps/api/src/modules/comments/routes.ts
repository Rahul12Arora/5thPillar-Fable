import { Router } from 'express';
import { requireAuth, requireTier } from '../../middleware/auth.js';
import { rateLimit } from '../../middleware/rate-limit.js';
import {
  createCommentHandler,
  deleteCommentHandler,
  editCommentHandler,
  listCommentsHandler,
  voteCommentHandler,
} from './controller.js';

export const commentsRoutes: Router = Router();

commentsRoutes.post(
  '/issues/:id/comments',
  requireAuth,
  requireTier('L1'),
  // §7.4: stricter write limits — 30 comments/hour.
  rateLimit({ name: 'comment_create', limit: 30, windowSec: 3600, keyFn: (req) => req.user?.id ?? 'anon' }),
  createCommentHandler,
);
commentsRoutes.get('/issues/:id/comments', listCommentsHandler);
commentsRoutes.patch('/comments/:id', requireAuth, editCommentHandler);
commentsRoutes.delete('/comments/:id', requireAuth, deleteCommentHandler);
commentsRoutes.post('/comments/:id/vote', requireAuth, requireTier('L1'), voteCommentHandler);
