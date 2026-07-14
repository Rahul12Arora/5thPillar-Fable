import { Types } from 'mongoose';
import { Notification } from './model.js';

export interface NotificationInput {
  type: string;
  title: string;
  body: string;
  link: string;
  payload?: Record<string, unknown>;
}

const CHUNK = 500;

/** Batched insert — fan-out jobs call this per follower page (§7.7). */
export async function notifyUsers(userIds: string[], input: NotificationInput): Promise<number> {
  let created = 0;
  for (let i = 0; i < userIds.length; i += CHUNK) {
    const chunk = userIds.slice(i, i + CHUNK);
    await Notification.insertMany(
      chunk.map((userId) => ({
        userId: new Types.ObjectId(userId),
        type: input.type,
        title: input.title,
        body: input.body,
        link: input.link,
        payload: input.payload ?? {},
      })),
      { ordered: false },
    );
    created += chunk.length;
  }
  return created;
}

export async function listNotifications(userId: string, cursor: string | undefined, limit: number) {
  const filter: Record<string, unknown> = { userId: new Types.ObjectId(userId) };
  if (cursor) filter._id = { $lt: new Types.ObjectId(cursor) };
  const docs = await Notification.find(filter).sort({ _id: -1 }).limit(limit + 1);
  const page = docs.slice(0, limit);
  const unread = await Notification.countDocuments({ userId: new Types.ObjectId(userId), readAt: null });
  return {
    notifications: page.map((n) => ({
      id: n.id as string,
      type: n.type,
      title: n.title,
      body: n.body,
      link: n.link,
      readAt: n.readAt,
      createdAt: n.createdAt,
    })),
    unread,
    nextCursor: docs.length > limit ? (page.at(-1)!.id as string) : null,
  };
}

export async function markRead(userId: string, ids: string[] | 'all'): Promise<void> {
  const filter: Record<string, unknown> = { userId: new Types.ObjectId(userId), readAt: null };
  if (ids !== 'all') filter._id = { $in: ids.map((id) => new Types.ObjectId(id)) };
  await Notification.updateMany(filter, { readAt: new Date() });
}
