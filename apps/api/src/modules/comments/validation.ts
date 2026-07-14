import { z } from 'zod';
import { COMMENT_STANCES, MAX_PAGE_LIMIT, objectIdSchema } from '@fifth-pillar/shared';

export const createCommentSchema = z.object({
  body: z.string().min(2).max(5000),
  stance: z.enum(COMMENT_STANCES).nullish(),
  parentId: objectIdSchema.optional(),
});

export const listCommentsQuerySchema = z.object({
  sort: z.enum(['top', 'new']).default('top'),
  parentId: objectIdSchema.optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_LIMIT).default(20),
});

export const editCommentSchema = z.object({
  body: z.string().min(2).max(5000),
});

export const voteCommentSchema = z.object({
  value: z.union([z.literal(1), z.literal(-1), z.literal(0)]),
});
