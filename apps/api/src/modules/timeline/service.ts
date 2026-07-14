import { Types } from 'mongoose';
import {
  timelinePayloadSchemas,
  type TimelineActorType,
  type TimelineEventType,
} from '@fifth-pillar/shared';
import { TimelineCounter, TimelineEvent, type TimelineEventDoc } from './model.js';

/**
 * §7.6: single writer path — ONLY this module writes timeline_events. Other
 * modules emit domain events consumed by ./listeners.ts.
 */
export async function appendEvent(input: {
  issueId: string;
  eventType: TimelineEventType;
  actorType: TimelineActorType;
  actorId?: string | null;
  payload: Record<string, unknown>;
  correctsEventSeq?: number;
}): Promise<TimelineEventDoc> {
  // Every payload is validated against its typed schema before insert (§5.7).
  const schema = timelinePayloadSchemas[input.eventType as keyof typeof timelinePayloadSchemas];
  const payload = schema.parse(input.payload);

  const counter = await TimelineCounter.findOneAndUpdate(
    { issueId: new Types.ObjectId(input.issueId) },
    { $inc: { seq: 1 } },
    { upsert: true, new: true },
  );

  return TimelineEvent.create({
    issueId: input.issueId,
    seq: counter.seq,
    eventType: input.eventType,
    actorType: input.actorType,
    actorId: input.actorId ?? null,
    payload,
    correctsEventSeq: input.correctsEventSeq ?? null,
    at: new Date(),
  });
}

export interface TimelinePage {
  events: Array<{
    seq: number;
    eventType: TimelineEventType;
    actorType: TimelineActorType;
    payload: Record<string, unknown>;
    correctsEventSeq: number | null;
    at: Date;
  }>;
  nextCursor: string | null;
}

/** Recent events across many issues (followed-issue feed, §9 /me). */
export async function listRecentForIssues(issueIds: string[], limit: number): Promise<TimelineEventDoc[]> {
  if (issueIds.length === 0) return [];
  return TimelineEvent.find({ issueId: { $in: issueIds.map((id) => new Types.ObjectId(id)) } })
    .sort({ at: -1 })
    .limit(limit);
}

/** Public timeline: ascending, cursor = last seen seq (§7.6). */
export async function listEvents(issueId: string, cursor: string | undefined, limit: number): Promise<TimelinePage> {
  const afterSeq = cursor ? Number(cursor) : 0;
  const docs = await TimelineEvent.find({
    issueId: new Types.ObjectId(issueId),
    seq: { $gt: Number.isFinite(afterSeq) ? afterSeq : 0 },
  })
    .sort({ seq: 1 })
    .limit(limit + 1);

  const page = docs.slice(0, limit);
  return {
    events: page.map((e) => ({
      seq: e.seq,
      eventType: e.eventType,
      actorType: e.actorType,
      payload: e.payload,
      correctsEventSeq: e.correctsEventSeq,
      at: e.at,
    })),
    nextCursor: docs.length > limit ? String(page.at(-1)!.seq) : null,
  };
}
