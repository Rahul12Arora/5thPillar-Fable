import { z } from 'zod';
import { DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT } from '../constants.js';

/** Mongo ObjectId as a hex string. */
export const objectIdSchema = z.string().regex(/^[a-f0-9]{24}$/i, 'invalid id');

/** Cursor pagination for all list endpoints (§6): max limit 50. */
export const cursorPaginationSchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_LIMIT).default(DEFAULT_PAGE_LIMIT),
});
export type CursorPagination = z.infer<typeof cursorPaginationSchema>;

/**
 * E.164 phone number. Phase 1 signup/vote gates additionally restrict the
 * country prefix to the allow-list (+91) at the service layer.
 */
export const phoneE164Schema = z.string().regex(/^\+[1-9]\d{6,14}$/, 'invalid E.164 phone');

/** GeoJSON Point [lng, lat]. */
export const geoPointSchema = z.object({
  type: z.literal('Point'),
  coordinates: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
});
export type GeoPoint = z.infer<typeof geoPointSchema>;
