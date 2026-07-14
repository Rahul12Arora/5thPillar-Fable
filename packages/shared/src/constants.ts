import type { CredibilityLevel, IssueScope } from './enums.js';

export const API_PREFIX = '/api/v1';

/** Phase 1 in-country gate (§3 Decision 1): +91 numbers only. */
export const PHONE_COUNTRY_ALLOW_LIST = ['IN'] as const;

/**
 * Scope-aware quorum defaults (§3 Decision 2). All thresholds are required;
 * admin can override per poll.
 */
export const DEFAULT_LOCATION_QUORUM = {
  minTotalVotes: 1000,
  minVerifiedVotes: 100,
  /** Fraction of active registered users in the location (0.3 = 30%). */
  minActiveAreaShare: 0.3,
} as const;

export const DEFAULT_NATIONAL_QUORUM = {
  minTotalVotes: 25000,
  minVerifiedVotes: 2500,
  /** Distinct top-level regions represented among located voters. */
  minDistinctRegions: 10,
  breadthLevel: 'state',
} as const;

/**
 * Who may raise which scope (§3 Decision 10). Minimum credibility level per
 * scope; moderators bypass. Configurable via admin at runtime.
 */
export const DEFAULT_SCOPE_CREATION_RULES: Record<IssueScope, CredibilityLevel> = {
  ward: 'new',
  zone: 'new',
  city: 'new',
  state: 'trusted',
  national: 'veteran',
};

/** REPORTED → COMMUNITY_VERIFIED at N distinct L1+ confirmations (§7.1). */
export const DEFAULT_CONFIRMATIONS_TO_VERIFY = 10;
/** Auto-trigger a poll at M confirmations (§7.1). */
export const DEFAULT_CONFIRMATIONS_TO_AUTO_POLL = 50;

/**
 * §7.1 mandate floors, per scope (mean severity on the 1–5 scale that a
 * severity poll must reach, on top of full quorum, for CONSENSUS_BUILDING →
 * MANDATED). National floors default higher than local. Admin-configurable
 * in M6.
 */
export const MANDATE_SEVERITY_FLOORS: Record<IssueScope, number> = {
  ward: 3.5,
  zone: 3.5,
  city: 3.5,
  state: 4,
  national: 4,
};

export const DEFAULT_POLL_DURATION_DAYS = 7;

export const LOCATION_CHANGE_COOLDOWN_DAYS = 90;
export const HANDLE_RENAME_COOLDOWN_DAYS = 30;

/** Credibility level bands (§7.5). */
export const CREDIBILITY_BANDS = {
  new: { min: 0 },
  trusted: { min: 50 },
  veteran: { min: 200 },
} as const;

/** §8.8: phoneEncrypted purge window after account deletion. */
export const PHONE_PURGE_RETENTION_DAYS = 180;

/** List endpoints: cursor pagination cap (§6). */
export const MAX_PAGE_LIMIT = 50;
export const DEFAULT_PAGE_LIMIT = 20;

/** Media upload limits (§6 media). */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;

/** Trending decay half-life in hours (§7.8). */
export const TRENDING_HALF_LIFE_HOURS = 72;

/** Escalation reminder milestones in days (§7.7). */
export const ESCALATION_MILESTONE_DAYS = [30, 60, 90, 180] as const;
