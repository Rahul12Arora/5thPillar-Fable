import mongoose, { Schema, type Document, type Types } from 'mongoose';

/** §5.13 notifications. */
export interface NotificationDoc extends Document<Types.ObjectId> {
  userId: Types.ObjectId;
  type: string;
  title: string;
  body: string;
  link: string;
  payload: Record<string, unknown>;
  readAt: Date | null;
  channelState: { inApp: boolean; emailQueuedAt: Date | null; emailSentAt: Date | null };
  createdAt: Date;
  updatedAt: Date;
}

const notificationSchema = new Schema<NotificationDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, required: true },
    title: { type: String, required: true },
    body: { type: String, default: '' },
    link: { type: String, default: '' },
    payload: { type: Schema.Types.Mixed, default: {} },
    readAt: { type: Date, default: null },
    channelState: {
      inApp: { type: Boolean, default: true },
      emailQueuedAt: { type: Date, default: null },
      emailSentAt: { type: Date, default: null },
    },
  },
  { timestamps: true },
);
notificationSchema.index({ userId: 1, readAt: 1, createdAt: -1 });
// §5.13: optional TTL for read items after 180 days.
notificationSchema.index({ readAt: 1 }, { expireAfterSeconds: 180 * 24 * 60 * 60, sparse: true });

export const Notification = mongoose.model<NotificationDoc>('Notification', notificationSchema, 'notifications');

/** Idempotency markers for the reminder engine (§7.7: per issue/poll + milestone). */
interface ReminderMarkDoc extends Document {
  key: string;
}

const reminderMarkSchema = new Schema<ReminderMarkDoc>(
  { key: { type: String, required: true, unique: true } },
  { timestamps: true },
);

export const ReminderMark = mongoose.model<ReminderMarkDoc>('ReminderMark', reminderMarkSchema, 'reminder_marks');

/** True exactly once per key. */
export async function claimMark(key: string): Promise<boolean> {
  try {
    await ReminderMark.create({ key });
    return true;
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return false;
    throw err;
  }
}
