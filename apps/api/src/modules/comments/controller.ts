import type { Request, Response } from 'express';
import { objectIdSchema } from '@fifth-pillar/shared';
import { publicMiniByIds } from '../users/service.js';
import { createComment, deleteComment, editComment, listComments, toPublicComment, voteComment } from './service.js';
import { createCommentSchema, editCommentSchema, listCommentsQuerySchema, voteCommentSchema } from './validation.js';

export async function createCommentHandler(req: Request, res: Response): Promise<void> {
  const issueId = objectIdSchema.parse(req.params.id);
  const input = createCommentSchema.parse(req.body);
  const comment = await createComment(issueId, req.user!.id, input);
  const authorMap = await publicMiniByIds([req.user!.id]);
  res.status(201).json({ comment: await toPublicComment(comment, authorMap) });
}

export async function listCommentsHandler(req: Request, res: Response): Promise<void> {
  const issueId = objectIdSchema.parse(req.params.id);
  const query = listCommentsQuerySchema.parse(req.query);
  res.json(await listComments(issueId, query));
}

export async function editCommentHandler(req: Request, res: Response): Promise<void> {
  const commentId = objectIdSchema.parse(req.params.id);
  const { body } = editCommentSchema.parse(req.body);
  const comment = await editComment(commentId, req.user!.id, body);
  const authorMap = await publicMiniByIds([req.user!.id]);
  res.json({ comment: await toPublicComment(comment, authorMap) });
}

export async function deleteCommentHandler(req: Request, res: Response): Promise<void> {
  const commentId = objectIdSchema.parse(req.params.id);
  await deleteComment(commentId, req.user!.id);
  res.json({ ok: true });
}

export async function voteCommentHandler(req: Request, res: Response): Promise<void> {
  const commentId = objectIdSchema.parse(req.params.id);
  const { value } = voteCommentSchema.parse(req.body);
  res.json(await voteComment(commentId, req.user!.id, value));
}
