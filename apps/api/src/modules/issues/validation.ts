import { z } from 'zod';
import {
  ISSUE_SCOPES,
  ISSUE_STATUSES,
  MAX_PAGE_LIMIT,
  objectIdSchema,
} from '@fifth-pillar/shared';

export const createIssueSchema = z.object({
  title: z.string().min(8).max(140),
  description: z.string().min(20).max(5000),
  categoryId: objectIdSchema,
  location: z
    .object({
      geoUnitId: objectIdSchema.optional(),
      lat: z.number().min(-90).max(90).optional(),
      lng: z.number().min(-180).max(180).optional(),
    })
    .optional(),
  affectedGeoUnitIds: z.array(objectIdSchema).max(20).optional(),
  mediaIds: z.array(objectIdSchema).max(10).optional(),
  accountableAuthority: z.string().max(200).optional(),
});

export const createIssueQuerySchema = z.object({
  force: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export const listIssuesQuerySchema = z.object({
  scope: z.enum(ISSUE_SCOPES).optional(),
  geoUnitId: objectIdSchema.optional(),
  category: z.string().max(50).optional(),
  status: z.enum(ISSUE_STATUSES).optional(),
  sort: z.enum(['trending', 'new', 'most_supported']).default('new'),
  bbox: z
    .string()
    .regex(/^-?[\d.]+,-?[\d.]+,-?[\d.]+,-?[\d.]+$/)
    .optional()
    .transform((v) => (v ? (v.split(',').map(Number) as [number, number, number, number]) : undefined)),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_LIMIT).default(20),
});

export const updateIssueSchema = z
  .object({
    title: z.string().min(8).max(140).optional(),
    description: z.string().min(20).max(5000).optional(),
    categoryId: objectIdSchema.optional(),
    accountableAuthority: z.string().max(200).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });

export const confirmIssueSchema = z.object({
  note: z.string().max(1000).optional(),
  mediaIds: z.array(objectIdSchema).max(5).optional(),
});
