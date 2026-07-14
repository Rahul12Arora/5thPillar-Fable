import { z } from 'zod';
import { GEO_LEVELS, objectIdSchema } from '@fifth-pillar/shared';

export const listUnitsQuerySchema = z.object({
  level: z.enum(GEO_LEVELS).optional(),
  parentId: objectIdSchema.optional(),
});

export const resolveQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
});
