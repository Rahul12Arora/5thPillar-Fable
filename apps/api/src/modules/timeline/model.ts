import mongoose, { Schema, type Document, type Types } from 'mongoose';
import {
  TIMELINE_ACTOR_TYPES,
  TIMELINE_EVENT_TYPES,
  type TimelineActorType,
  type TimelineEventType,
} from '@fifth-pillar/shared';

/**
 * §5.7 timeline_events — APPEND-ONLY. No update/delete endpoints exist,
 * anywhere, ever. Corrections are new events referencing `correctsEventSeq`.
 */
export interface TimelineEventDoc extends Document<Types.ObjectId> {
  issueId: Types.ObjectId;
  seq: number;
  eventType: TimelineEventType;
  actorType: TimelineActorType;
  actorId: Types.ObjectId | null;
  payload: Record<string, unknown>;
  correctsEventSeq: number | null;
  at: Date;
  createdAt: Date;
  updatedAt: Date;
}

const timelineEventSchema = new Schema<TimelineEventDoc>(
  {
    issueId: { type: Schema.Types.ObjectId, ref: 'Issue', required: true },
    seq: { type: Number, required: true },
    eventType: { type: String, enum: TIMELINE_EVENT_TYPES, required: true },
    actorType: { type: String, enum: TIMELINE_ACTOR_TYPES, required: true },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    payload: { type: Schema.Types.Mixed, required: true },
    correctsEventSeq: { type: Number, default: null },
    at: { type: Date, required: true },
  },
  { timestamps: true },
);
timelineEventSchema.index({ issueId: 1, seq: 1 }, { unique: true });
timelineEventSchema.index({ issueId: 1, at: 1 });

export const TimelineEvent = mongoose.model<TimelineEventDoc>('TimelineEvent', timelineEventSchema, 'timeline_events');

/** Per-issue monotonic sequence source (§7.6) — findOneAndUpdate is atomic. */
interface TimelineCounterDoc extends Document {
  issueId: Types.ObjectId;
  seq: number;
}

const timelineCounterSchema = new Schema<TimelineCounterDoc>({
  issueId: { type: Schema.Types.ObjectId, required: true, unique: true },
  seq: { type: Number, default: 0 },
});

export const TimelineCounter = mongoose.model<TimelineCounterDoc>('TimelineCounter', timelineCounterSchema, 'timeline_counters');
