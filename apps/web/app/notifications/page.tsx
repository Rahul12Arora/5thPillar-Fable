'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, getToken } from '../../lib/client-api';
import { formatDate } from '../../lib/format';

interface NotificationDto {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string;
  readAt: string | null;
  createdAt: string;
}

export default function NotificationsPage() {
  const [items, setItems] = useState<NotificationDto[]>([]);
  const [unread, setUnread] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const loggedIn = typeof window !== 'undefined' && Boolean(getToken());

  const load = useCallback(async (cursor?: string) => {
    const res = await api<{ notifications: NotificationDto[]; unread: number; nextCursor: string | null }>(
      `/notifications?limit=30${cursor ? `&cursor=${cursor}` : ''}`,
    );
    setItems((prev) => (cursor ? [...prev, ...res.notifications] : res.notifications));
    setUnread(res.unread);
    setNextCursor(res.nextCursor);
  }, []);

  useEffect(() => {
    if (loggedIn) void load().catch(() => undefined);
  }, [load, loggedIn]);

  async function markAllRead() {
    await api('/notifications/read', { method: 'POST', body: { ids: 'all' } });
    await load();
  }

  if (!loggedIn) {
    return (
      <main className="mx-auto max-w-md px-4 py-16 text-center">
        <p className="text-neutral-600">
          <Link href="/onboarding" className="font-medium text-emerald-700 underline">
            Join
          </Link>{' '}
          to receive updates on issues you follow.
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Notifications</h1>
        {unread > 0 && (
          <button onClick={() => void markAllRead()} className="text-sm font-medium text-emerald-700 hover:underline">
            Mark all read ({unread})
          </button>
        )}
      </div>

      <ul className="mt-6 space-y-2">
        {items.length === 0 ? (
          <p className="rounded-lg border border-dashed border-neutral-300 bg-white py-12 text-center text-sm text-neutral-500">
            Nothing yet. Follow issues to get updates when they move.
          </p>
        ) : (
          items.map((item) => (
            <li
              key={item.id}
              className={`rounded-lg border p-3 ${item.readAt ? 'border-neutral-100 bg-white' : 'border-emerald-200 bg-emerald-50/50'}`}
            >
              <Link href={item.link || '#'} className="block">
                <p className={`text-sm ${item.readAt ? 'text-neutral-600' : 'font-medium text-neutral-900'}`}>{item.title}</p>
                {item.body && <p className="mt-0.5 text-xs text-neutral-500">{item.body}</p>}
                <p className="mt-1 text-xs text-neutral-400">{formatDate(item.createdAt)}</p>
              </Link>
            </li>
          ))
        )}
      </ul>
      {nextCursor && (
        <button onClick={() => void load(nextCursor)} className="mt-4 w-full rounded-md border border-neutral-200 py-2 text-sm text-neutral-600">
          Load more
        </button>
      )}
    </main>
  );
}
