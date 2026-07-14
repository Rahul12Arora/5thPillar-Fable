import mongoose, { Schema, type Document, type Types } from 'mongoose';
import {
  DUPLICATE_STATUSES,
  ISSUE_SCOPES,
  ISSUE_STATUSES,
  type DuplicateStatus,
  type IssueScope,
  type IssueStatus,
} from '@fifth-pillar/shared';

/** §5.5 issues. `scope` is DERIVED at creation: national when untagged. */
export interface IssueDoc extends Document<Types.ObjectId> {
  title: string;
  slug: string;
  description: string;
  categoryId: Types.ObjectId;
  scope: IssueScope;
  location: {
    geoUnitId: Types.ObjectId;
    point: { type: 'Point'; coordinates: [number, number] } | null;
  } | null;
  affectedGeoUnitIds: Types.ObjectId[];
  status: IssueStatus;
  statusHistory: Array<{
    from: IssueStatus | null;
    to: IssueStatus;
    actorId: Types.ObjectId | null;
    reason: string | null;
    at: Date;
  }>;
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
  createdBy: Types.ObjectId;
  mergedIntoIssueId: Types.ObjectId | null;
  officialResponseAt: Date | null;
  firstReportedAt: Date;
  accountableAuthority: string | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const issueSchema = new Schema<IssueDoc>(
  {
    title: { type: String, required: true },
    slug: { type: String, required: true, unique: true },
    description: { type: String, required: true },
    categoryId: { type: Schema.Types.ObjectId, ref: 'Category', required: true },
    scope: { type: String, enum: ISSUE_SCOPES, required: true },
    location: {
      type: {
        geoUnitId: { type: Schema.Types.ObjectId, ref: 'GeoUnit', required: true },
        point: {
          type: { type: String, enum: ['Point'] },
          coordinates: { type: [Number] },
        },
      },
      default: null,
      _id: false,
    },
    affectedGeoUnitIds: [{ type: Schema.Types.ObjectId, ref: 'GeoUnit' }],
    status: { type: String, enum: ISSUE_STATUSES, default: 'REPORTED' },
    statusHistory: [
      {
        from: { type: String, enum: [...ISSUE_STATUSES, null], default: null },
        to: { type: String, enum: ISSUE_STATUSES, required: true },
        actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
        reason: { type: String, default: null },
        at: { type: Date, required: true },
        _id: false,
      },
    ],
    severityScore: { type: Number, default: null },
    counters: {
      followers: { type: Number, default: 0 },
      comments: { type: Number, default: 0 },
      totalVotes: { type: Number, default: 0 },
      verifiedVotes: { type: Number, default: 0 },
      evidenceCount: { type: Number, default: 0 },
      confirmations: { type: Number, default: 0 },
      distinctRegions: { type: Number, default: 0 },
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    mergedIntoIssueId: { type: Schema.Types.ObjectId, ref: 'Issue', default: null },
    officialResponseAt: { type: Date, default: null },
    firstReportedAt: { type: Date, required: true },
    accountableAuthority: { type: String, default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

issueSchema.index({ scope: 1, status: 1 });
issueSchema.index({ 'location.geoUnitId': 1, status: 1 });
issueSchema.index({ categoryId: 1, status: 1 });
issueSchema.index({ 'location.point': '2dsphere' }, { sparse: true });
// Behind the search-service abstraction so Atlas Search can replace it (§5.5).
issueSchema.index({ title: 'text', description: 'text' });
issueSchema.index({ 'counters.confirmations': -1, _id: -1 });

export const Issue = mongoose.model<IssueDoc>('Issue', issueSchema, 'issues');

/** §5.6 issue_confirmations — "I face this too / I agree this matters". */
export interface IssueConfirmationDoc extends Document<Types.ObjectId> {
  issueId: Types.ObjectId;
  userId: Types.ObjectId;
  note: string | null;
  mediaIds: Types.ObjectId[];
}

const confirmationSchema = new Schema<IssueConfirmationDoc>(
  {
    issueId: { type: Schema.Types.ObjectId, ref: 'Issue', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    note: { type: String, default: null },
    mediaIds: [{ type: Schema.Types.ObjectId, ref: 'Media' }],
  },
  { timestamps: true },
);
confirmationSchema.index({ issueId: 1, userId: 1 }, { unique: true });

export const IssueConfirmation = mongoose.model<IssueConfirmationDoc>('IssueConfirmation', confirmationSchema, 'issue_confirmations');

/** §5.17 categories — scope-agnostic. */
export interface CategoryDoc extends Document<Types.ObjectId> {
  key: string;
  label: string;
  icon: string;
  active: boolean;
}

const categorySchema = new Schema<CategoryDoc>(
  {
    key: { type: String, required: true, unique: true },
    label: { type: String, required: true },
    icon: { type: String, default: 'circle-dot' },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

export const Category = mongoose.model<CategoryDoc>('Category', categorySchema, 'categories');

/** §5.18 duplicate_candidates. */
export interface DuplicateCandidateDoc extends Document<Types.ObjectId> {
  issueId: Types.ObjectId;
  candidateIssueId: Types.ObjectId;
  score: number;
  signals: { distanceMeters: number | null; textSim: number };
  status: DuplicateStatus;
  resolvedBy: Types.ObjectId | null;
}

const duplicateCandidateSchema = new Schema<DuplicateCandidateDoc>(
  {
    issueId: { type: Schema.Types.ObjectId, ref: 'Issue', required: true },
    candidateIssueId: { type: Schema.Types.ObjectId, ref: 'Issue', required: true },
    score: { type: Number, required: true },
    signals: {
      distanceMeters: { type: Number, default: null },
      textSim: { type: Number, required: true },
    },
    status: { type: String, enum: DUPLICATE_STATUSES, default: 'pending' },
    resolvedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);
duplicateCandidateSchema.index({ status: 1, createdAt: 1 });

export const DuplicateCandidate = mongoose.model<DuplicateCandidateDoc>('DuplicateCandidate', duplicateCandidateSchema, 'duplicate_candidates');
