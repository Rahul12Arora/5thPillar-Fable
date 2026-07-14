import type { Request, Response } from 'express';
import { objectIdSchema } from '@fifth-pillar/shared';
import {
  confirmIssue,
  createIssue,
  getIssueBySlug,
  listCategories,
  listIssues,
  toPublicIssue,
  updateIssue,
} from './service.js';
import {
  confirmIssueSchema,
  createIssueQuerySchema,
  createIssueSchema,
  listIssuesQuerySchema,
  updateIssueSchema,
} from './validation.js';

export async function createIssueHandler(req: Request, res: Response): Promise<void> {
  const body = createIssueSchema.parse(req.body);
  const { force } = createIssueQuerySchema.parse(req.query);
  const result = await createIssue(req.user!.id, { ...body, force });
  if (!result.created) {
    // §6: possible duplicates — caller either joins one or retries ?force=true.
    res.status(409).json({ duplicates: result.duplicates });
    return;
  }
  res.status(201).json({ issue: await toPublicIssue(result.issue) });
}

export async function listIssuesHandler(req: Request, res: Response): Promise<void> {
  const query = listIssuesQuerySchema.parse(req.query);
  res.json(await listIssues(query));
}

export async function getIssueHandler(req: Request, res: Response): Promise<void> {
  const issue = await getIssueBySlug(req.params.slug as string);
  res.json({ issue: await toPublicIssue(issue) });
}

export async function updateIssueHandler(req: Request, res: Response): Promise<void> {
  const id = objectIdSchema.parse(req.params.id);
  const patch = updateIssueSchema.parse(req.body);
  const issue = await updateIssue(id, req.user!.id, patch);
  res.json({ issue: await toPublicIssue(issue) });
}

export async function confirmIssueHandler(req: Request, res: Response): Promise<void> {
  const id = objectIdSchema.parse(req.params.id);
  const input = confirmIssueSchema.parse(req.body ?? {}); // Express 5: body is undefined when none sent
  const result = await confirmIssue(id, req.user!.id, input);
  res.status(201).json(result);
}

export async function listCategoriesHandler(_req: Request, res: Response): Promise<void> {
  res.json({ categories: await listCategories() });
}
