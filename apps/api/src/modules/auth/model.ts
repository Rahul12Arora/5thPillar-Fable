import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { OTP_PURPOSES, type OtpPurpose } from '@fifth-pillar/shared';

/** §5.2 otp_challenges. Rate limiting lives in Redis, not here. */
export interface OtpChallengeDoc extends Document<Types.ObjectId> {
  phoneHash: string;
  otpHash: string;
  purpose: OtpPurpose;
  attempts: number;
  expiresAt: Date;
  consumedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const otpChallengeSchema = new Schema<OtpChallengeDoc>(
  {
    phoneHash: { type: String, required: true, index: true },
    otpHash: { type: String, required: true },
    purpose: { type: String, enum: OTP_PURPOSES, required: true },
    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
otpChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const OtpChallenge = mongoose.model<OtpChallengeDoc>('OtpChallenge', otpChallengeSchema, 'otp_challenges');

/** §5.3 refresh_tokens — rotation with family-reuse detection. */
export interface RefreshTokenDoc extends Document<Types.ObjectId> {
  userId: Types.ObjectId;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  ipHash: string;
  userAgentHash: string;
  createdAt: Date;
  updatedAt: Date;
}

const refreshTokenSchema = new Schema<RefreshTokenDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    familyId: { type: String, required: true, index: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    ipHash: { type: String, required: true },
    userAgentHash: { type: String, required: true },
  },
  { timestamps: true },
);
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RefreshToken = mongoose.model<RefreshTokenDoc>('RefreshToken', refreshTokenSchema, 'refresh_tokens');
