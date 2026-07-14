import mongoose, { Schema, type Document, type Types } from 'mongoose';
import {
  FLAG_STATUSES,
  FLAG_TARGET_TYPES,
  type FlagStatus,
  type FlagTargetType,
} from '@fifth-pillar/shared';

/** §5.15 flags. */
export const FLAG_REASONS = [
  'spam',
  'abuse',
  'misinformation',
  'off_topic',
  'privacy_violation',
  'other',
] as const;
export type FlagReason = (typeof FLAG_REASONS)[number];

export interface FlagDoc extends Document<Types.ObjectId> {
  targetType: FlagTargetType;
  targetId: Types.ObjectId;
  reporterId: Types.ObjectId;
  reason: FlagReason;
  note: string | null;
  status: FlagStatus;
  resolvedBy: Types.ObjectId | null;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const flagSchema = new Schema<FlagDoc>(
  {
    targetType: { type: String, enum: FLAG_TARGET_TYPES, required: true },
    targetId: { type: Schema.Types.ObjectId, required: true },
    reporterId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reason: { type: String, enum: FLAG_REASONS, required: true },
    note: { type: String, default: null },
    status: { type: String, enum: FLAG_STATUSES, default: 'open' },
    resolvedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
flagSchema.index({ status: 1, createdAt: 1 });
flagSchema.index({ targetType: 1, targetId: 1, reporterId: 1 }, { unique: true });

export const Flag = mongoose.model<FlagDoc>('Flag', flagSchema, 'flags');

/** §5.16 moderation_actions — append-only audit. EVERY privileged mutation. */
export interface ModerationActionDoc extends Document<Types.ObjectId> {
  actorId: Types.ObjectId;
  action: string;
  targetType: string;
  targetId: string;
  reason: string | null;
  metadata: Record<string, unknown>;
  at: Date;
}

const moderationActionSchema = new Schema<ModerationActionDoc>(
  {
    actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    action: { type: String, required: true },
    targetType: { type: String, required: true },
    targetId: { type: String, required: true },
    reason: { type: String, default: null },
    metadata: { type: Schema.Types.Mixed, default: {} },
    at: { type: Date, required: true },
  },
  { timestamps: true },
);
moderationActionSchema.index({ at: -1 });

export const ModerationAction = mongoose.model<ModerationActionDoc>('ModerationAction', moderationActionSchema, 'moderation_actions');

/** §5.16: single audit entrypoint — no privileged mutation skips this. */
export async function audit(input: {
  actorId: string;
  action: string;
  targetType: string;
  targetId: string;
  reason?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  await ModerationAction.create({
    actorId: new mongoose.Types.ObjectId(input.actorId),
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId,
    reason: input.reason ?? null,
    metadata: input.metadata ?? {},
    at: new Date(),
  });
}
