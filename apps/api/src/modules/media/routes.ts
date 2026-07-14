import { Router } from 'express';
import { objectIdSchema } from '@fifth-pillar/shared';
import { requireAuth, requireTier } from '../../middleware/auth.js';
import { rateLimit } from '../../middleware/rate-limit.js';
import { completeHandler, presignHandler } from './controller.js';
import { listIssueMedia } from './service.js';

export const mediaRoutes: Router = Router();

mediaRoutes.get('/issues/:id/media', async (req, res) => {
  const issueId = objectIdSchema.parse(req.params.id);
  res.json({ media: await listIssueMedia(issueId) });
});

mediaRoutes.post(
  '/media/presign',
  requireAuth,
  requireTier('L1'),
  rateLimit({ name: 'media_presign', limit: 30, windowSec: 3600, keyFn: (req) => req.user?.id ?? 'anon' }),
  presignHandler,
);
mediaRoutes.post('/media/complete', requireAuth, requireTier('L1'), completeHandler);
