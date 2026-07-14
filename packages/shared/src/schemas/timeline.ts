import { z } from 'zod';
import { GEO_MATCHES, ISSUE_SCOPES, ISSUE_STATUSES, MEDIA_KINDS, POLL_TYPES } from '../enums.js';

/**
 * §5.7: timeline event payloads are typed per eventType and zod-validated by
 * the timeline module (the single writer). The web app renders from these
 * same schemas in M4.
 */
export const timelinePayloadSchemas = {
  ISSUE_REPORTED: z.object({
    title: z.string(),
    scope: z.enum(ISSUE_SCOPES),
    categoryKey: z.string(),
    locationName: z.string().nullable(),
  }),
  CONFIRMATION_MILESTONE: z.object({
    count: z.number().int().min(1),
  }),
  EVIDENCE_ADDED: z.object({
    mediaId: z.string(),
    kind: z.enum(MEDIA_KINDS),
    geoMatch: z.enum(GEO_MATCHES),
  }),
  STATUS_CHANGED: z.object({
    from: z.enum(ISSUE_STATUSES),
    to: z.enum(ISSUE_STATUSES),
    reason: z.string().nullable(),
  }),
  POLL_OPENED: z.object({
    pollId: z.string(),
    type: z.enum(POLL_TYPES),
    question: z.string(),
    endsAt: z.string(),
  }),
  POLL_CLOSED: z.object({
    pollId: z.string(),
  }),
  POLL_RESULT: z.object({
    pollId: z.string(),
    distribution: z.record(z.string(), z.number()),
    totalVotes: z.number().int(),
    verifiedVotes: z.number().int(),
    distinctRegions: z.number().int().nullable(),
    quorumMet: z.boolean(),
  }),
  OFFICIAL_RESPONSE_LOGGED: z.object({
    summary: z.string(),
    authority: z.string().nullable(),
    sourceUrl: z.string().nullable(),
  }),
  ESCALATION_REMINDER: z.object({
    day: z.number().int(),
    authority: z.string().nullable(),
  }),
  MODERATOR_NOTE: z.object({
    note: z.string(),
  }),
  ISSUE_MERGED: z.object({
    fromIssueId: z.string(),
    intoIssueId: z.string(),
  }),
} as const;

export type TimelinePayloadOf<T extends keyof typeof timelinePayloadSchemas> = z.infer<
  (typeof timelinePayloadSchemas)[T]
>;

/** §5.17 seeded category keys (extensible via admin in M6). */
export const SEED_CATEGORIES = [
  { key: 'civic_infrastructure', label: 'Civic Infrastructure', icon: 'building' },
  { key: 'water', label: 'Water', icon: 'droplet' },
  { key: 'sanitation', label: 'Sanitation', icon: 'trash' },
  { key: 'roads_transport', label: 'Roads & Transport', icon: 'bus' },
  { key: 'environment', label: 'Environment', icon: 'leaf' },
  { key: 'public_health', label: 'Public Health', icon: 'heart-pulse' },
  { key: 'education', label: 'Education', icon: 'graduation-cap' },
  { key: 'energy_policy', label: 'Energy Policy', icon: 'zap' },
  { key: 'governance', label: 'Governance', icon: 'landmark' },
  { key: 'public_safety', label: 'Public Safety', icon: 'shield' },
  { key: 'digital_rights', label: 'Digital Rights', icon: 'lock' },
  { key: 'other', label: 'Other', icon: 'circle-dot' },
] as const;
