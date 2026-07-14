import mongoose, { Schema, type Document, type Types } from 'mongoose';

/** §5.12 follows — per-issue notification prefs. */
export interface FollowDoc extends Document<Types.ObjectId> {
  userId: Types.ObjectId;
  issueId: Types.ObjectId;
  notif: { timeline: boolean; polls: boolean; digest: boolean };
  createdAt: Date;
  updatedAt: Date;
}

const followSchema = new Schema<FollowDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    issueId: { type: Schema.Types.ObjectId, ref: 'Issue', required: true },
    notif: {
      timeline: { type: Boolean, default: true },
      polls: { type: Boolean, default: true },
      digest: { type: Boolean, default: true },
    },
  },
  { timestamps: true },
);
followSchema.index({ userId: 1, issueId: 1 }, { unique: true });
followSchema.index({ issueId: 1 });

export const Follow = mongoose.model<FollowDoc>('Follow', followSchema, 'follows');
