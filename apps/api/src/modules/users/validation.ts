import { z } from 'zod';
import { EMAIL_DIGEST_PREFS, objectIdSchema } from '@fifth-pillar/shared';
import { HANDLE_PATTERN } from './handle.js';

export const updateMeSchema = z
  .object({
    handle: z.string().regex(HANDLE_PATTERN, 'Handle must be 3–30 chars: letters, digits, underscore').optional(),
    prefs: z
      .object({
        emailDigest: z.enum(EMAIL_DIGEST_PREFS).optional(),
        pushEnabled: z.boolean().optional(),
        notifyOnFollowedIssue: z.boolean().optional(),
        notifyPollDeadlines: z.boolean().optional(),
      })
      .optional(),
  })
  .refine((v) => v.handle !== undefined || v.prefs !== undefined, { message: 'Nothing to update' });

export const setLocationSchema = z
  .object({
    geoUnitId: objectIdSchema.optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
  })
  .refine((v) => v.geoUnitId !== undefined || (v.lat !== undefined && v.lng !== undefined), {
    message: 'Provide geoUnitId or lat/lng',
  });

export const handleParamSchema = z.object({ handle: z.string().min(3).max(30) });
