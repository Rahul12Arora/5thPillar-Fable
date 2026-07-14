import { Router } from 'express';
import { z } from 'zod';
import { toPublicIssue } from '../issues/service.js';
import { searchIssues } from './service.js';

const searchQuerySchema = z.object({
  q: z.string().min(2).max(200),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const searchRoutes: Router = Router();

searchRoutes.get('/search', async (req, res) => {
  const { q, limit } = searchQuerySchema.parse(req.query);
  const issues = await searchIssues(q, limit);
  res.json({ results: await Promise.all(issues.map(toPublicIssue)) });
});
