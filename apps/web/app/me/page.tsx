'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, getToken } from '../../lib/client-api';
import { useAuth } from '../../lib/auth';
import type { IssueDto, PollDto, TimelineEventDto } from '../../lib/types';
import { IssueCard } from '../../components/issue-card';
import { PollCard } from '../../components/poll-card';
import { formatDate } from '../../lib/format';

type ClosingPoll = PollDto & { issue: { slug: string; title: string } | null };

interface FeedItem {
  issue: { id: string; title: string; slug: string; scope: string; status: string };
  event: TimelineEventDto;
}

interface NotificationDto {
  id: string;
  type: string;
  title: string;
  link: string;
  readAt: string | null;
  createdAt: string;
}

/** §9 /me dashboard: followed feed, polls closing this week, reminders. */
export default function MePage() {
  const { user, loading } = useAuth();
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [followed, setFollowed] = useState<IssueDto[]>([]);
  const [closing, setClosing] = useState<ClosingPoll[]>([]);
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (!getToken()) return;
    void api<{ items: FeedItem[] }>('/users/me/feed').then((r) => setFeed(r.items)).catch(() => undefined);
    void api<{ issues: IssueDto[] }>('/users/me/follows').then((r) => setFollowed(r.issues)).catch(() => undefined);
    void api<{ polls: ClosingPoll[] }>('/polls/closing-soon?days=7').then((r) => setClosing(r.polls)).catch(() => undefined);
    void api<{ notifications: NotificationDto[]; unread: number }>('/notifications?limit=5')
      .then((r) => {
        setNotifications(r.notifications);
        setUnread(r.unread);
      })
      .catch(() => undefined);
  }, []);

  if (!loading && !user) {
    return (
      <main className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="text-2xl font-bold">Your dashboard</h1>
        <p className="mt-3 text-neutral-600">Join to follow issues, vote, and get reminders.</p>
        <Link href="/onboarding" className="mt-6 inline-block rounded-md bg-emerald-700 px-6 py-3 font-semibold text-white">
          Join Fifth Pillar
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{user ? `Hello, ${user.handle}` : 'Your dashboard'}</h1>
        <Link href="/notifications" className="text-sm font-medium text-emerald-700 hover:underline">
          Notifications{unread > 0 && <span className="ml-1 rounded-full bg-emerald-700 px-2 py-0.5 text-xs text-white">{unread}</span>}
        </Link>
      </div>
      {user && !user.location && (
        <p className="mt-3 rounded-md bg-sky-50 p-3 text-sm text-sky-900">
          You vote nationally. Add an optional location in your next 90-day window to also vote on local issues —{' '}
          <Link href="/onboarding" className="underline">
            set it up
          </Link>
          .
        </p>
      )}

      <div className="mt-6 grid gap-8 lg:grid-cols-3">
        <section className="lg:col-span-2">
          <h2 className="mb-3 text-lg font-bold">Activity on issues you follow</h2>
          {feed.length === 0 ? (
            <p className="rounded-lg border border-dashed border-neutral-300 bg-white py-10 text-center text-sm text-neutral-500">
              Follow issues to build your feed.{' '}
              <Link href="/issues" className="font-medium text-emerald-700 hover:underline">
                Explore →
              </Link>
            </p>
          ) : (
            <ul className="space-y-2">
              {feed.map((item) => (
                <li key={`${item.issue.id}:${item.event.seq}`} className="rounded-lg border border-neutral-200 bg-white p-3 text-sm">
                  <Link href={`/issues/${item.issue.slug}`} className="font-medium text-neutral-900 hover:underline">
                    {item.issue.title}
                  </Link>
                  <p className="mt-0.5 text-xs text-neutral-500">
                    {item.event.eventType.replaceAll('_', ' ').toLowerCase()} · {formatDate(item.event.at)}
                  </p>
                </li>
              ))}
            </ul>
          )}

          {followed.length > 0 && (
            <>
              <h2 className="mb-3 mt-8 text-lg font-bold">Issues you follow</h2>
              <div className="grid gap-4 md:grid-cols-2">
                {followed.slice(0, 6).map((issue) => (
                  <IssueCard key={issue.id} issue={issue} />
                ))}
              </div>
            </>
          )}
        </section>

        <aside className="space-y-6">
          <div>
            <h2 className="mb-3 text-lg font-bold">Polls closing this week</h2>
            {closing.length === 0 ? (
              <p className="text-sm text-neutral-400">Nothing closing soon.</p>
            ) : (
              <div className="space-y-3">
                {closing
                  .filter((poll) => poll.issue)
                  .map((poll) => (
                    <PollCard key={poll.id} poll={poll} slug={poll.issue!.slug} />
                  ))}
              </div>
            )}
          </div>
          <div>
            <h2 className="mb-3 text-lg font-bold">Recent notifications</h2>
            {notifications.length === 0 ? (
              <p className="text-sm text-neutral-400">All caught up.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {notifications.map((n) => (
                  <li key={n.id} className={`rounded-md border p-2.5 ${n.readAt ? 'border-neutral-100 text-neutral-500' : 'border-emerald-200 bg-emerald-50/50'}`}>
                    <Link href={n.link || '/notifications'} className="hover:underline">
                      {n.title}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}
