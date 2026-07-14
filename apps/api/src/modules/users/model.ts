import mongoose, { Schema, type Document, type Types } from 'mongoose';
import {
  CREDIBILITY_LEVELS,
  EMAIL_DIGEST_PREFS,
  GEO_LEVELS,
  L2_METHODS,
  L2_STATUSES,
  USER_ROLES,
  USER_STATUSES,
  VERIFICATION_TIERS,
  type CredibilityLevel,
  type EmailDigestPref,
  type GeoLevel,
  type L2Method,
  type L2Status,
  type UserRole,
  type UserStatus,
  type VerificationTier,
} from '@fifth-pillar/shared';

/**
 * §5.1 users. Hard privacy rules (§8): no real-name field exists; phone is
 * stored only as hash + AES-GCM ciphertext and NEVER leaves the database via
 * any API path.
 */
export interface UserDoc extends Document<Types.ObjectId> {
  handle: string;
  handleChangedAt: Date | null;
  avatarSeed: string;
  email?: string;
  emailVerifiedAt: Date | null;
  phoneHash: string;
  phoneEncrypted: string;
  phoneCountry: string;
  verificationTier: VerificationTier;
  location: {
    geoUnitId: Types.ObjectId;
    level: Exclude<GeoLevel, 'country'>;
    changedAt: Date;
  } | null;
  /** Enforces the 90-day cooldown even across unset→set sequences. */
  lastLocationChangeAt: Date | null;
  l2Verification: {
    method: L2Method;
    status: L2Status;
    geoUnitId: Types.ObjectId;
    reviewedBy: Types.ObjectId | null;
    reviewedAt: Date | null;
    evidenceMediaIds: Types.ObjectId[];
  } | null;
  roles: UserRole[];
  credibilityScore: number;
  credibilityLevel: CredibilityLevel;
  prefs: {
    emailDigest: EmailDigestPref;
    pushEnabled: boolean;
    notifyOnFollowedIssue: boolean;
    notifyPollDeadlines: boolean;
  };
  status: UserStatus;
  /** Any authenticated request marks activity — feeds activeUsers30d (§7.3). */
  lastActiveAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDoc>(
  {
    handle: { type: String, required: true, unique: true },
    handleChangedAt: { type: Date, default: null },
    avatarSeed: { type: String, required: true },
    email: { type: String, lowercase: true, trim: true },
    emailVerifiedAt: { type: Date, default: null },
    phoneHash: { type: String, required: true, unique: true },
    phoneEncrypted: { type: String, required: true },
    phoneCountry: { type: String, required: true },
    verificationTier: { type: String, enum: VERIFICATION_TIERS, default: 'L1' },
    location: {
      type: {
        geoUnitId: { type: Schema.Types.ObjectId, ref: 'GeoUnit', required: true },
        level: { type: String, enum: GEO_LEVELS.filter((l) => l !== 'country'), required: true },
        changedAt: { type: Date, required: true },
      },
      default: null,
      _id: false,
    },
    lastLocationChangeAt: { type: Date, default: null },
    l2Verification: {
      type: {
        method: { type: String, enum: L2_METHODS, required: true },
        status: { type: String, enum: L2_STATUSES, required: true },
        geoUnitId: { type: Schema.Types.ObjectId, ref: 'GeoUnit', required: true },
        reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
        reviewedAt: { type: Date, default: null },
        evidenceMediaIds: [{ type: Schema.Types.ObjectId }],
      },
      default: null,
      _id: false,
    },
    roles: { type: [String], enum: USER_ROLES, default: ['citizen'] },
    credibilityScore: { type: Number, default: 0 },
    credibilityLevel: { type: String, enum: CREDIBILITY_LEVELS, default: 'new' },
    prefs: {
      emailDigest: { type: String, enum: EMAIL_DIGEST_PREFS, default: 'weekly' },
      pushEnabled: { type: Boolean, default: true },
      notifyOnFollowedIssue: { type: Boolean, default: true },
      notifyPollDeadlines: { type: Boolean, default: true },
    },
    status: { type: String, enum: USER_STATUSES, default: 'active' },
    lastActiveAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

userSchema.index({ email: 1 }, { unique: true, sparse: true });
userSchema.index({ 'location.geoUnitId': 1, verificationTier: 1 });

export const User = mongoose.model<UserDoc>('User', userSchema, 'users');
