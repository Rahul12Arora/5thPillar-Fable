import { Router } from 'express';
import { cursorPaginationSchema, objectIdSchema } from '@fifth-pillar/shared';
import { listEvents } from './service.js';

export const timelineRoutes: Router = Router();

/** Public, ascending, cursor-paginated (§6). */
timelineRoutes.get('/issues/:id/timeline', async (req, res) => {
  const issueId = objectIdSchema.parse(req.params.id);
  const { cursor, limit } = cursorPaginationSchema.parse(req.query);
  res.json(await listEvents(issueId, cursor, limit));
});
