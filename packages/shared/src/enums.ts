/**
 * Canonical enums for the whole platform. Keep these as const tuples so both
 * zod schemas and Mongoose enums derive from a single source of truth.
 */

/** Geographic hierarchy levels (§5.4). `country` is the root; `ward` the leaf. */
export const GEO_LEVELS = ['country', 'state', 'city', 'zone', 'ward'] as const;
export type GeoLevel = (typeof GEO_LEVELS)[number];

/**
 * Issue/poll scope (§3). `national` is the base case (no location tagged);
 * a tagged location narrows scope to the level of the tagged geo unit.
 */
export const ISSUE_SCOPES = ['national', 'state', 'city', 'zone', 'ward'] as const;
export type IssueScope = (typeof ISSUE_SCOPES)[number];

/** Scopes that carry a location (everything except national). */
export const LOCATION_SCOPES = ['state', 'city', 'zone', 'ward'] as const;
export type LocationScope = (typeof LOCATION_SCOPES)[number];

/** Verification tiers (§3 Decision 1). Voting opens at L1. */
export const VERIFICATION_TIERS = ['L0', 'L1', 'L2'] as const;
export type VerificationTier = (typeof VERIFICATION_TIERS)[number];

/** Issue lifecycle states (§7.1). */
export const ISSUE_STATUSES = [
  'REPORTED',
  'COMMUNITY_VERIFIED',
  'CONSENSUS_BUILDING',
  'MANDATED',
  'REJECTED',
  'MERGED',
  'ARCHIVED',
] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];

/** Append-only timeline event types (§5.7). */
export const TIMELINE_EVENT_TYPES = [
  'ISSUE_REPORTED',
  'CONFIRMATION_MILESTONE',
  'EVIDENCE_ADDED',
  'STATUS_CHANGED',
  'POLL_OPENED',
  'POLL_CLOSED',
  'POLL_RESULT',
  'OFFICIAL_RESPONSE_LOGGED',
  'ESCALATION_REMINDER',
  'MODERATOR_NOTE',
  'ISSUE_MERGED',
] as const;
export type TimelineEventType = (typeof TIMELINE_EVENT_TYPES)[number];

export const TIMELINE_ACTOR_TYPES = ['user', 'moderator', 'system'] as const;
export type TimelineActorType = (typeof TIMELINE_ACTOR_TYPES)[number];

/** Poll types (§5.8). */
export const POLL_TYPES = ['severity_scale', 'binary', 'multi_option'] as const;
export type PollType = (typeof POLL_TYPES)[number];

export const POLL_STATUSES = ['scheduled', 'open', 'closed', 'voided'] as const;
export type PollStatus = (typeof POLL_STATUSES)[number];

export const USER_ROLES = ['citizen', 'moderator', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const USER_STATUSES = ['active', 'suspended', 'banned'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/** Public credibility levels (§7.5). Raw scores are never exposed. */
export const CREDIBILITY_LEVELS = ['new', 'trusted', 'veteran'] as const;
export type CredibilityLevel = (typeof CREDIBILITY_LEVELS)[number];

export const L2_METHODS = ['geo_checkins', 'utility_bill', 'rwa_attestation'] as const;
export type L2Method = (typeof L2_METHODS)[number];

export const L2_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type L2Status = (typeof L2_STATUSES)[number];

export const OTP_PURPOSES = ['signup', 'login', 'location_change'] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];

export const MEDIA_KINDS = ['image', 'video'] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

/** Evidence-vs-issue-location signal (§5.14). */
export const GEO_MATCHES = ['inside_scope', 'nearby', 'mismatch', 'no_gps'] as const;
export type GeoMatch = (typeof GEO_MATCHES)[number];

export const MODERATION_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type ModerationStatus = (typeof MODERATION_STATUSES)[number];

export const COMMENT_STANCES = ['support', 'oppose', 'neutral'] as const;
export type CommentStance = (typeof COMMENT_STANCES)[number];

export const COMMENT_STATUSES = ['visible', 'flagged_hidden', 'removed'] as const;
export type CommentStatus = (typeof COMMENT_STATUSES)[number];

export const FLAG_TARGET_TYPES = ['issue', 'comment', 'media', 'user'] as const;
export type FlagTargetType = (typeof FLAG_TARGET_TYPES)[number];

export const FLAG_STATUSES = ['open', 'upheld', 'dismissed'] as const;
export type FlagStatus = (typeof FLAG_STATUSES)[number];

export const DUPLICATE_STATUSES = ['pending', 'merged', 'dismissed'] as const;
export type DuplicateStatus = (typeof DUPLICATE_STATUSES)[number];

export const EMAIL_DIGEST_PREFS = ['off', 'daily', 'weekly'] as const;
export type EmailDigestPref = (typeof EMAIL_DIGEST_PREFS)[number];
