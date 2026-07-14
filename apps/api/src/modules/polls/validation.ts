import { z } from 'zod';
import { POLL_TYPES } from '@fifth-pillar/shared';

export const createPollSchema = z.object({
  type: z.enum(POLL_TYPES),
  question: z.string().min(10).max(300),
  options: z
    .array(z.object({ key: z.string().regex(/^[a-z0-9_]{1,30}$/), label: z.string().min(1).max(100) }))
    .max(8)
    .optional(),
  scaleConfig: z
    .object({
      min: z.literal(1),
      max: z.literal(5),
      labels: z.array(z.string().max(40)).length(5),
    })
    .optional(),
  startsAt: z.coerce.date().optional(),
  endsAt: z.coerce.date().optional(),
  quorum: z
    .object({
      minTotalVotes: z.number().int().min(1).optional(),
      minVerifiedVotes: z.number().int().min(0).optional(),
      minActiveAreaShare: z.number().min(0).max(1).optional(),
      minDistinctRegions: z.number().int().min(1).optional(),
    })
    .optional(),
});

export const castVoteSchema = z.object({
  choice: z.union([z.string().max(30), z.number().int()]),
});
