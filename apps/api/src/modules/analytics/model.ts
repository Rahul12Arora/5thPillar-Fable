import mongoose, { Schema, type Document, type Types } from 'mongoose';

/** §5.19 analytics_events — 90-day TTL. Also carries velocity alerts (§7.4). */
export interface AnalyticsEventDoc extends Document<Types.ObjectId> {
  type: string;
  userId: Types.ObjectId | null;
  scope: string | null;
  geoUnitId: Types.ObjectId | null;
  payload: Record<string, unknown>;
  at: Date;
}

const analyticsEventSchema = new Schema<AnalyticsEventDoc>(
  {
    type: { type: String, required: true, index: true },
    userId: { type: Schema.Types.ObjectId, default: null },
    scope: { type: String, default: null },
    geoUnitId: { type: Schema.Types.ObjectId, default: null },
    payload: { type: Schema.Types.Mixed, default: {} },
    at: { type: Date, required: true },
  },
  { timestamps: true },
);
analyticsEventSchema.index({ at: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });
analyticsEventSchema.index({ type: 1, at: -1 });

export const AnalyticsEvent = mongoose.model<AnalyticsEventDoc>('AnalyticsEvent', analyticsEventSchema, 'analytics_events');

export async function trackEvent(input: {
  type: string;
  userId?: string | null;
  scope?: string | null;
  geoUnitId?: string | null;
  payload?: Record<string, unknown>;
}): Promise<void> {
  await AnalyticsEvent.create({
    type: input.type,
    userId: input.userId ? new mongoose.Types.ObjectId(input.userId) : null,
    scope: input.scope ?? null,
    geoUnitId: input.geoUnitId ? new mongoose.Types.ObjectId(input.geoUnitId) : null,
    payload: input.payload ?? {},
    at: new Date(),
  });
}
