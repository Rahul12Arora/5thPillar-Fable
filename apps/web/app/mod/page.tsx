'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, ApiError } from '../../lib/client-api';
import { useAuth } from '../../lib/auth';
import { formatDate } from '../../lib/format';

interface FlagRow {
  id: string;
  targetType: string;
  targetId: string;
  reason: string;
  note: string | null;
  reporter: { handle: string } | null;
  createdAt: string;
}
interface DupRow {
  id: string;
  score: number;
  signals: { textSim: number; distanceMeters: number | null };
  issue: { id: string; title: string; slug: string };
  candidate: { id: string; title: string; slug: string };
}
interface MediaRow {
  id: string;
  kind: string;
  thumbUrl: string | null;
  url: string;
  geoMatch: string | null;
  issue: { title: string; slug: string } | null;
}
interface L2Row {
  userId: string;
  user: { handle: string } | null;
  method: string;
  geoUnit: { name: string; level: string } | null;
  submittedAt: string;
}
interface AlertRow {
  id: string;
  scope: string | null;
  payload: { kind: string; pollId?: string; share?: number; lastHour?: number; signups?: number };
  at: string;
}

function Section({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-neutral-200 bg-white p-4">
      <h2 className="mb-3 flex items-center gap-2 font-semibold">
        {title}
        <span className={`rounded-full px-2 py-0.5 text-xs ${count > 0 ? 'bg-amber-100 text-amber-800' : 'bg-neutral-100 text-neutral-400'}`}>
          {count}
        </span>
      </h2>
      {children}
    </section>
  );
}

/** §10 moderator dashboard: flags, duplicates, media, L2, integrity alerts. */
export default function ModPage() {
  const { user, loading } = useAuth();
  const [flags, setFlags] = useState<FlagRow[]>([]);
  const [dups, setDups] = useState<DupRow[]>([]);
  const [media, setMedia] = useState<MediaRow[]>([]);
  const [l2, setL2] = useState<L2Row[]>([]);
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [f, d, m, l, a] = await Promise.all([
        api<{ flags: FlagRow[] }>('/mod/flags?status=open'),
        api<{ duplicates: DupRow[] }>('/mod/duplicates'),
        api<{ media: MediaRow[] }>('/mod/media'),
        api<{ queue: L2Row[] }>('/mod/l2-queue'),
        api<{ alerts: AlertRow[] }>('/mod/alerts'),
      ]);
      setFlags(f.flags);
      setDups(d.duplicates);
      setMedia(m.media);
      setL2(l.queue);
      setAlerts(a.alerts);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load queues');
    }
  }, []);

  const isMod = user?.roles.includes('moderator') || user?.roles.includes('admin');
  useEffect(() => {
    if (isMod) void loadAll();
  }, [isMod, loadAll]);

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Action failed');
    }
  }

  if (!loading && !isMod) {
    return <main className="mx-auto max-w-md px-4 py-16 text-center text-neutral-500">Moderator access required.</main>;
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <h1 className="text-2xl font-bold">Moderation</h1>
      {error && <p className="rounded-md bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

      <Section title="Integrity alerts" count={alerts.length}>
        {alerts.length === 0 ? (
          <p className="text-sm text-neutral-400">No anomalies flagged.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {alerts.map((a) => (
              <li key={a.id} className="rounded-md border border-amber-200 bg-amber-50 p-2.5">
                <b className="uppercase">{a.payload.kind.replaceAll('_', ' ')}</b>
                {a.scope && <span className="ml-2 text-xs">({a.scope} scope)</span>}
                <span className="ml-2 text-xs text-neutral-600">
                  {a.payload.share !== undefined && `share ${Math.round(a.payload.share * 100)}%`}
                  {a.payload.lastHour !== undefined && ` · ${a.payload.lastHour} votes/hr`}
                  {a.payload.signups !== undefined && `${a.payload.signups} signups/hr`}
                </span>
                <span className="ml-2 text-xs text-neutral-400">{formatDate(a.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Open flags" count={flags.length}>
        {flags.map((f) => (
          <div key={f.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 py-2 text-sm last:border-0">
            <span>
              <b className="capitalize">{f.targetType}</b> · {f.reason.replaceAll('_', ' ')}
              {f.note && <span className="text-neutral-500"> — “{f.note}”</span>}
              <span className="ml-2 text-xs text-neutral-400">by {f.reporter?.handle ?? '—'}</span>
            </span>
            <span className="flex gap-2">
              <button
                onClick={() => void act(() => api(`/mod/flags/${f.id}/resolve`, { method: 'POST', body: { outcome: 'upheld' } }))}
                className="rounded bg-rose-600 px-3 py-1 text-xs font-semibold text-white"
              >
                Uphold
              </button>
              <button
                onClick={() => void act(() => api(`/mod/flags/${f.id}/resolve`, { method: 'POST', body: { outcome: 'dismissed' } }))}
                className="rounded border border-neutral-300 px-3 py-1 text-xs"
              >
                Dismiss
              </button>
            </span>
          </div>
        ))}
        {flags.length === 0 && <p className="text-sm text-neutral-400">Queue clear.</p>}
      </Section>

      <Section title="Duplicate candidates" count={dups.length}>
        {dups.map((d) => (
          <div key={d.id} className="border-b border-neutral-100 py-2 text-sm last:border-0">
            <p>
              <Link href={`/issues/${d.issue.slug}`} className="font-medium text-emerald-700 hover:underline">
                {d.issue.title}
              </Link>{' '}
              <span className="text-neutral-400">may duplicate</span>{' '}
              <Link href={`/issues/${d.candidate.slug}`} className="font-medium text-emerald-700 hover:underline">
                {d.candidate.title}
              </Link>
              <span className="ml-2 text-xs text-neutral-400">
                sim {Math.round(d.signals.textSim * 100)}%{d.signals.distanceMeters !== null && ` · ${d.signals.distanceMeters}m`}
              </span>
            </p>
            <div className="mt-1 flex gap-2">
              <button
                onClick={() => void act(() => api(`/mod/duplicates/${d.id}/merge`, { method: 'POST' }))}
                className="rounded bg-violet-600 px-3 py-1 text-xs font-semibold text-white"
              >
                Merge into “{d.candidate.title.slice(0, 30)}…”
              </button>
              <button
                onClick={() => void act(() => api(`/mod/duplicates/${d.id}/dismiss`, { method: 'POST' }))}
                className="rounded border border-neutral-300 px-3 py-1 text-xs"
              >
                Not a duplicate
              </button>
            </div>
          </div>
        ))}
        {dups.length === 0 && <p className="text-sm text-neutral-400">Queue clear.</p>}
      </Section>

      <Section title="Media review" count={media.length}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {media.map((m) => (
            <div key={m.id} className="rounded-md border border-neutral-200 p-2 text-xs">
              {m.kind === 'image' ? (
                <img src={m.thumbUrl ?? m.url} alt="" className="aspect-square w-full rounded object-cover" />
              ) : (
                <div className="flex aspect-square items-center justify-center text-2xl">🎞️</div>
              )}
              <p className="mt-1 truncate text-neutral-500">{m.issue?.title ?? 'Unattached'}</p>
              <p className="text-neutral-400">{m.geoMatch?.replaceAll('_', ' ')}</p>
              <div className="mt-1 flex gap-1">
                <button
                  onClick={() => void act(() => api(`/mod/media/${m.id}/review`, { method: 'POST', body: { approve: true } }))}
                  className="flex-1 rounded bg-emerald-700 py-1 font-semibold text-white"
                >
                  ✓
                </button>
                <button
                  onClick={() =>
                    void act(() => api(`/mod/media/${m.id}/review`, { method: 'POST', body: { approve: false, rejectionReason: 'Not suitable' } }))
                  }
                  className="flex-1 rounded bg-rose-600 py-1 font-semibold text-white"
                >
                  ✕
                </button>
              </div>
            </div>
          ))}
        </div>
        {media.length === 0 && <p className="text-sm text-neutral-400">Queue clear.</p>}
      </Section>

      <Section title="L2 residency verifications" count={l2.length}>
        {l2.map((row) => (
          <div key={row.userId} className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 py-2 text-sm last:border-0">
            <span>
              <b>{row.user?.handle ?? row.userId}</b> · {row.method.replaceAll('_', ' ')} ·{' '}
              {row.geoUnit ? `${row.geoUnit.name} (${row.geoUnit.level})` : '—'}
            </span>
            <span className="flex gap-2">
              <button
                onClick={() => void act(() => api(`/mod/l2/${row.userId}/review`, { method: 'POST', body: { approve: true } }))}
                className="rounded bg-emerald-700 px-3 py-1 text-xs font-semibold text-white"
              >
                Approve
              </button>
              <button
                onClick={() => void act(() => api(`/mod/l2/${row.userId}/review`, { method: 'POST', body: { approve: false } }))}
                className="rounded border border-neutral-300 px-3 py-1 text-xs"
              >
                Reject
              </button>
            </span>
          </div>
        ))}
        {l2.length === 0 && <p className="text-sm text-neutral-400">Queue clear.</p>}
      </Section>
    </main>
  );
}
