import mongoose, { Schema, type Document, type Types } from 'mongoose';
import {
  COMMENT_STANCES,
  COMMENT_STATUSES,
  type CommentStance,
  type CommentStatus,
} from '@fifth-pillar/shared';

/** §5.10 comments — threaded, with optional stance tags. */
export interface CommentDoc extends Document<Types.ObjectId> {
  issueId: Types.ObjectId;
  parentId: Types.ObjectId | null;
  body: string;
  stance: CommentStance | null;
  authorId: Types.ObjectId;
  counters: { up: number; down: number; replies: number };
  /** Denormalized up−down, drives sort=top. */
  score: number;
  status: CommentStatus;
  deletedAt: Date | null;
  editedAt: Date | null;
  /** §7.5: +1 credibility once, the first time score reaches 5. */
  credibilityAwardedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const commentSchema = new Schema<CommentDoc>(
  {
    issueId: { type: Schema.Types.ObjectId, ref: 'Issue', required: true },
    parentId: { type: Schema.Types.ObjectId, ref: 'Comment', default: null },
    body: { type: String, required: true },
    stance: { type: String, enum: COMMENT_STANCES, default: null },
    authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    counters: {
      up: { type: Number, default: 0 },
      down: { type: Number, default: 0 },
      replies: { type: Number, default: 0 },
    },
    score: { type: Number, default: 0 },
    status: { type: String, enum: COMMENT_STATUSES, default: 'visible' },
    deletedAt: { type: Date, default: null },
    editedAt: { type: Date, default: null },
    credibilityAwardedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
commentSchema.index({ issueId: 1, parentId: 1, createdAt: -1 });
commentSchema.index({ issueId: 1, parentId: 1, score: -1 });
commentSchema.index({ authorId: 1, createdAt: -1 });

export const Comment = mongoose.model<CommentDoc>('Comment', commentSchema, 'comments');

/** §5.11 comment_votes. */
export interface CommentVoteDoc extends Document<Types.ObjectId> {
  commentId: Types.ObjectId;
  userId: Types.ObjectId;
  value: 1 | -1;
}

const commentVoteSchema = new Schema<CommentVoteDoc>(
  {
    commentId: { type: Schema.Types.ObjectId, ref: 'Comment', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    value: { type: Number, enum: [1, -1], required: true },
  },
  { timestamps: true },
);
commentVoteSchema.index({ commentId: 1, userId: 1 }, { unique: true });

export const CommentVote = mongoose.model<CommentVoteDoc>('CommentVote', commentVoteSchema, 'comment_votes');
