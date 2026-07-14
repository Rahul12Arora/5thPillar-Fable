'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, ApiError, getToken } from '../lib/client-api';
import type { PollDto } from '../lib/types';
import { formatCount } from '../lib/format';

function Countdown({ endsAt }: { endsAt: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const ms = new Date(endsAt).getTime() - now;
  if (ms <= 0) return <span className="text-sm text-neutral-500">Closing…</span>;
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return (
    <span className="font-mono text-sm text-neutral-700">
      {d > 0 && `${d}d `}
      {h}h {m}m {s}s
    </span>
  );
}

/** Closed poll: distribution bars from the immutable snapshot. */
function Results({ poll }: { poll: PollDto }) {
  const snap = poll.resultsSnapshot;
  if (!snap) return null;
  const entries = Object.entries(snap.distribution).sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
  const max = Math.max(1, ...entries.map(([, n]) => n));
  const labelOf = (key: string) =>
    poll.type === 'severity_scale'
      ? `${key} — ${poll.scaleConfig?.labels[Number(key) - (poll.scaleConfig?.min ?? 1)] ?? ''}`
      : (poll.options.find((o) => o.key === key)?.label ?? key);
  return (
    <div className="space-y-2">
      <h4 className="text-sm font-semibold">Final results</h4>
      {entries.map(([key, n]) => (
        <div key={key}>
          <div className="mb-0.5 flex justify-between text-xs text-neutral-600">
            <span>{labelOf(key)}</span>
            <span>
              {formatCount(n)} ({snap.totalVotes ? Math.round((n / snap.totalVotes) * 100) : 0}%)
            </span>
          </div>
          <div className="h-3 overflow-hidden rounded bg-neutral-100">
            <div className="h-full rounded bg-emerald-600" style={{ width: `${(n / max) * 100}%` }} />
          </div>
        </div>
      ))}
      {snap.severityMean !== null && (
        <p className="text-xs text-neutral-500">Mean severity: {snap.severityMean} / 5</p>
      )}
      <p className={`text-sm font-medium ${snap.quorumMet ? 'text-emerald-700' : 'text-neutral-500'}`}>
        {snap.quorumMet ? '✓ Quorum met — this result stands as documented public consensus.' : 'Quorum was not met.'}
      </p>
    </div>
  );
}

export function VotePanel({ poll }: { poll: PollDto }) {
  const [myChoice, setMyChoice] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loggedIn, setLoggedIn] = useState(false);

  useEffect(() => {
    setLoggedIn(Boolean(getToken()));
    if (getToken() && poll.status === 'open') {
      void api<{ vote: { choice: string } | null }>(`/polls/${poll.id}/my-vote`)
        .then((r) => setMyChoice(r.vote?.choice ?? null))
        .catch(() => undefined);
    }
  }, [poll.id, poll.status]);

  if (poll.status === 'closed' || poll.status === 'voided') return <Results poll={poll} />;

  const choices: Array<{ key: string; label: string }> =
    poll.type === 'severity_scale'
      ? Array.from({ length: (poll.scaleConfig?.max ?? 5) - (poll.scaleConfig?.min ?? 1) + 1 }, (_, i) => {
          const v = (poll.scaleConfig?.min ?? 1) + i;
          return { key: String(v), label: `${v} — ${poll.scaleConfig?.labels[i] ?? ''}` };
        })
      : poll.options;

  async function submit() {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/polls/${poll.id}/votes`, { method: 'POST', body: { choice: selected } });
      setMyChoice(selected);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Vote failed — try again');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold">Cast your vote</h4>
        <Countdown endsAt={poll.endsAt} />
      </div>
      <p className="text-xs text-neutral-400">
        Individual votes are secret. The choice distribution stays hidden until the poll closes.
      </p>
      {!loggedIn ? (
        <p className="rounded-md bg-neutral-50 p-3 text-sm">
          <Link href="/onboarding" className="font-medium text-emerald-700 underline">
            Join with your phone number
          </Link>{' '}
          to vote. You appear only under a pseudonym.
        </p>
      ) : myChoice ? (
        <p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">
          ✓ Your vote is in (you chose “{myChoice}”). Only you can see this.
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            {choices.map((c) => (
              <button
                key={c.key}
                onClick={() => setSelected(c.key)}
                className={`rounded-md border px-3 py-2 text-left text-sm transition ${
                  selected === c.key
                    ? 'border-emerald-600 bg-emerald-50 font-medium text-emerald-900'
                    : 'border-neutral-200 bg-white hover:border-neutral-300'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
          <button
            onClick={() => void submit()}
            disabled={!selected || busy}
            className="w-full rounded-md bg-emerald-700 py-2 text-sm font-semibold text-white disabled:opacity-40"
          >
            {busy ? 'Casting…' : 'Cast vote'}
          </button>
          {error && <p className="text-sm text-rose-600">{error}</p>}
        </>
      )}
    </div>
  );
}
