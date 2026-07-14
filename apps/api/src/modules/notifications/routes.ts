import { Router } from 'express';
import { z } from 'zod';
import { cursorPaginationSchema, objectIdSchema } from '@fifth-pillar/shared';
import { requireAuth } from '../../middleware/auth.js';
import { listNotifications, markRead } from './service.js';

const readSchema = z.object({
  ids: z.union([z.array(objectIdSchema).min(1).max(100), z.literal('all')]),
});

export const notificationsRoutes: Router = Router();

notificationsRoutes.get('/notifications', requireAuth, async (req, res) => {
  const { cursor, limit } = cursorPaginationSchema.parse(req.query);
  res.json(await listNotifications(req.user!.id, cursor, limit));
});

notificationsRoutes.post('/notifications/read', requireAuth, async (req, res) => {
  const { ids } = readSchema.parse(req.body);
  await markRead(req.user!.id, ids);
  res.json({ ok: true });
});
