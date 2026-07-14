import { z } from 'zod';
import { GEO_LEVELS } from '../enums.js';

/**
 * Scope-aware quorum configs (§5.8, §7.3). A poll carries exactly one of
 * these depending on whether it is location-scoped or national.
 */
export const locationQuorumSchema = z.object({
  minTotalVotes: z.number().int().min(1),
  minVerifiedVotes: z.number().int().min(0),
  /** Fraction (0–1) of geoUnit.stats.activeUsers30d. */
  minActiveAreaShare: z.number().min(0).max(1),
});
export type LocationQuorum = z.infer<typeof locationQuorumSchema>;

export const nationalQuorumSchema = z.object({
  minTotalVotes: z.number().int().min(1),
  minVerifiedVotes: z.number().int().min(0),
  /** Distinct breadthLevel geo units among located voters. */
  minDistinctRegions: z.number().int().min(1),
  breadthLevel: z.enum(GEO_LEVELS).default('state'),
});
export type NationalQuorum = z.infer<typeof nationalQuorumSchema>;
