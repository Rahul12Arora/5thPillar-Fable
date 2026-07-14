import mongoose, { Schema, type Document, type Types } from 'mongoose';
import {
  GEO_LEVELS,
  ISSUE_SCOPES,
  POLL_STATUSES,
  POLL_TYPES,
  VERIFICATION_TIERS,
  type GeoLevel,
  type IssueScope,
  type PollStatus,
  type PollType,
  type VerificationTier,
} from '@fifth-pillar/shared';

/**
 * §5.8 polls. There are deliberately NO per-option counters on this document:
 * the distribution exists nowhere until the closing job aggregates votes, so
 * an open poll cannot leak it (§3 Decision 4).
 */
export interface PollDoc extends Document<Types.ObjectId> {
  issueId: Types.ObjectId;
  type: PollType;
  question: string;
  options: Array<{ key: string; label: string }>;
  scaleConfig: { min: number; max: number; labels: string[] } | null;
  scope: IssueScope;
  eligibility: { minTier: VerificationTier; geoUnitIds: Types.ObjectId[] };
  quorum: {
    minTotalVotes: number;
    minVerifiedVotes: number;
    /** Location scopes only. */
    minActiveAreaShare: number | null;
    /** National scope only. */
    minDistinctRegions: number | null;
    breadthLevel: GeoLevel | null;
  };
  startsAt: Date;
  endsAt: Date;
  status: PollStatus;
  liveCounters: { totalVotes: number; verifiedVotes: number; distinctRegions: number };
  resultsSnapshot: {
    distribution: Record<string, number>;
    totalVotes: number;
    verifiedVotes: number;
    distinctRegions: number | null;
    areaShare: number | null;
    quorumMet: boolean;
    severityMean: number | null;
    closedAt: Date;
  } | null;
  createdBy: Types.ObjectId | null;
  trigger: 'moderator' | 'auto_confirmation_threshold';
  voidReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const pollSchema = new Schema<PollDoc>(
  {
    issueId: { type: Schema.Types.ObjectId, ref: 'Issue', required: true },
    type: { type: String, enum: POLL_TYPES, required: true },
    question: { type: String, required: true },
    options: [
      {
        key: { type: String, required: true },
        label: { type: String, required: true },
        _id: false,
      },
    ],
    scaleConfig: {
      type: {
        min: { type: Number, required: true },
        max: { type: Number, required: true },
        labels: [{ type: String }],
      },
      default: null,
      _id: false,
    },
    scope: { type: String, enum: ISSUE_SCOPES, required: true },
    eligibility: {
      minTier: { type: String, enum: VERIFICATION_TIERS, default: 'L1' },
      geoUnitIds: [{ type: Schema.Types.ObjectId, ref: 'GeoUnit' }],
    },
    quorum: {
      minTotalVotes: { type: Number, required: true },
      minVerifiedVotes: { type: Number, required: true },
      minActiveAreaShare: { type: Number, default: null },
      minDistinctRegions: { type: Number, default: null },
      breadthLevel: { type: String, enum: GEO_LEVELS, default: null },
    },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    status: { type: String, enum: POLL_STATUSES, default: 'scheduled' },
    liveCounters: {
      totalVotes: { type: Number, default: 0 },
      verifiedVotes: { type: Number, default: 0 },
      distinctRegions: { type: Number, default: 0 },
    },
    resultsSnapshot: { type: Schema.Types.Mixed, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    trigger: { type: String, enum: ['moderator', 'auto_confirmation_threshold'], default: 'moderator' },
    voidReason: { type: String, default: null },
  },
  { timestamps: true },
);
pollSchema.index({ issueId: 1, status: 1 });
pollSchema.index({ status: 1, endsAt: 1 });
pollSchema.index({ status: 1, startsAt: 1 });

export const Poll = mongoose.model<PollDoc>('Poll', pollSchema, 'polls');

/** §5.9 votes. The API must NEVER pair userId with choice (§8.3). */
export interface VoteDoc extends Document<Types.ObjectId> {
  pollId: Types.ObjectId;
  userId: Types.ObjectId;
  choice: string;
  voterTierAtCast: 'L1' | 'L2';
  locationAtCast: { geoUnitId: Types.ObjectId; level: GeoLevel } | null;
  castAt: Date;
  integrity: {
    ipHash: string;
    deviceFingerprintHash: string | null;
    phoneCountryAtCast: string;
    velocityFlag: boolean;
  };
}

const voteSchema = new Schema<VoteDoc>(
  {
    pollId: { type: Schema.Types.ObjectId, ref: 'Poll', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    choice: { type: String, required: true },
    voterTierAtCast: { type: String, enum: ['L1', 'L2'], required: true },
    locationAtCast: {
      type: {
        geoUnitId: { type: Schema.Types.ObjectId, required: true },
        level: { type: String, enum: GEO_LEVELS, required: true },
      },
      default: null,
      _id: false,
    },
    castAt: { type: Date, required: true },
    integrity: {
      ipHash: { type: String, required: true },
      deviceFingerprintHash: { type: String, default: null },
      phoneCountryAtCast: { type: String, required: true },
      velocityFlag: { type: Boolean, default: false },
    },
  },
  { timestamps: true },
);
// §5.9: THE anti-double-vote guarantee.
voteSchema.index({ pollId: 1, userId: 1 }, { unique: true });
voteSchema.index({ pollId: 1, 'locationAtCast.geoUnitId': 1 });

export const Vote = mongoose.model<VoteDoc>('Vote', voteSchema, 'votes');
