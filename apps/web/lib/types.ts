import type {
  CredibilityLevel,
  GeoLevel,
  GeoMatch,
  IssueScope,
  IssueStatus,
  MediaKind,
  PollStatus,
  PollType,
  TimelineActorType,
  TimelineEventType,
  VerificationTier,
} from '@fifth-pillar/shared';

/** API DTOs (mirror of the api serializers — the API is the source of truth). */

export interface GeoUnitDto {
  id: string;
  level: GeoLevel;
  name: string;
  code: string;
  parentId: string | null;
  centroid: { type: 'Point'; coordinates: [number, number] } | null;
  stats: { registeredUsers: number; l2Users: number; activeUsers30d: number };
}

export interface CategoryDto {
  id: string;
  key: string;
  label: string;
  icon: string;
}

export interface IssueDto {
  id: string;
  title: string;
  slug: string;
  /** §7.2: set when status is MERGED — the web 301s to this slug. */
  mergedIntoSlug?: string | null;
  description: string;
  category: { key: string; label: string; icon: string } | null;
  scope: IssueScope;
  location: { geoUnit: GeoUnitDto | null; point: [number, number] | null } | null;
  status: IssueStatus;
  severityScore: number | null;
  counters: {
    followers: number;
    comments: number;
    totalVotes: number;
    verifiedVotes: number;
    evidenceCount: number;
    confirmations: number;
    distinctRegions: number;
  };
  accountableAuthority: string | null;
  officialResponseAt: string | null;
  firstReportedAt: string;
  createdAt: string;
}

export interface TimelineEventDto {
  seq: number;
  eventType: TimelineEventType;
  actorType: TimelineActorType;
  payload: Record<string, unknown>;
  correctsEventSeq: number | null;
  at: string;
}

export interface PollDto {
  id: string;
  issueId: string;
  type: PollType;
  question: string;
  options: Array<{ key: string; label: string }>;
  scaleConfig: { min: number; max: number; labels: string[] } | null;
  scope: IssueScope;
  status: PollStatus;
  startsAt: string;
  endsAt: string;
  eligibility: { minTier: VerificationTier; geoUnitIds: string[] };
  quorum: {
    minTotalVotes: number;
    minVerifiedVotes: number;
    minActiveAreaShare: number | null;
    minDistinctRegions: number | null;
    breadthLevel: GeoLevel | null;
  };
  participation: {
    totalVotes: number;
    verifiedVotes: number;
    distinctRegions: number | null;
    areaShare: number | null;
  };
  resultsSnapshot?: {
    distribution: Record<string, number>;
    totalVotes: number;
    verifiedVotes: number;
    distinctRegions: number | null;
    areaShare: number | null;
    quorumMet: boolean;
    severityMean: number | null;
    closedAt: string;
  } | null;
}

export interface MediaDto {
  id: string;
  kind: MediaKind;
  url: string;
  thumbUrl: string | null;
  geoMatch: GeoMatch | null;
  moderationStatus: string;
  createdAt: string;
}

export interface MeDto {
  id: string;
  handle: string;
  avatarSeed: string;
  email: string | null;
  emailVerified: boolean;
  verificationTier: VerificationTier;
  roles: string[];
  credibilityLevel: CredibilityLevel;
  location: { geoUnitId: string; level: GeoLevel; name: string | null; changedAt: string } | null;
  prefs: Record<string, unknown>;
  createdAt: string;
}

export interface PublicProfileDto {
  handle: string;
  avatarSeed: string;
  credibilityLevel: CredibilityLevel;
  verificationTier?: 'L2';
  locationName: string | null;
  contributions: { issues: number; confirmations: number; comments: number };
  joinedAt: string;
}

export interface StatsOverviewDto {
  issues: number;
  mandated: number;
  citizens: number;
  activePolls: number;
  regionsCovered: number;
}
