import { z } from 'zod';
import { objectIdSchema } from '@fifth-pillar/shared';

export const presignSchema = z.object({
  mime: z.string().max(100),
  bytes: z.number().int().min(1),
});

export const completeSchema = z.object({
  s3Key: z.string().min(10).max(300),
  issueId: objectIdSchema.optional(),
});
