'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/client-api';
import { useAuth } from '../../lib/auth';
import { formatCount } from '../../lib/format';

interface AdminUser {
  id: string;
  handle: string;
  roles: string[];
  status: string;
  verificationTier: string;
  credibilityLevel: string;
}

interface Overview {
  activity: { dau: number; wau: number; mau: number; retentionApprox: { d1: number | null; d7: number | null; d30: number | null } };
  issues: { byScope: Record<string, number>; byStatus: Record<string, number> };
  polls: { openPolls: number; closedPolls: number; avgVotesPerClosedPoll: number; quorumMetRate: number | null; nationalBreadthDistribution: Record<string, number> };
  signupsPerRegion: Array<{ name: string; registeredUsers: number }>;
}

export default function AdminPage() {
  const { user, loading } = useAuth();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const isAdmin = user?.roles.includes('admin');

  const search = useCallback(async (query: string) => {
    const res = await api<{ users: AdminUser[] }>(`/admin/users${query ? `?q=${encodeURIComponent(query)}` : ''}`);
    setUsers(res.users);
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    void api<Overview>('/admin/analytics/overview').then(setOverview).catch(() => undefined);
    void search('').catch(() => undefined);
  }, [isAdmin, search]);

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      await search(q);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Action failed');
    }
  }

  if (!loading && !isAdmin) {
    return <main className="mx-auto max-w-md px-4 py-16 text-center text-neutral-500">Admin access required.</main>;
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <h1 className="text-2xl font-bold">Admin</h1>
      {error && <p className="rounded-md bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

      {overview && (
        <section className="rounded-lg border border-neutral-200 bg-white p-4">
          <h2 className="mb-3 font-semibold">Analytics</h2>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
            {(
              [
                [overview.activity.dau, 'DAU'],
                [overview.activity.wau, 'WAU'],
                [overview.activity.mau, 'MAU'],
                [overview.polls.openPolls, 'Open polls'],
                [overview.polls.closedPolls, 'Closed polls'],
                [overview.polls.avgVotesPerClosedPoll, 'Avg votes/poll'],
              ] as Array<[number, string]>
            ).map(([value, label]) => (
              <div key={label} className="rounded-md bg-neutral-50 p-3 text-center">
                <div className="text-lg font-bold text-emerald-700">{formatCount(value)}</div>
                <div className="text-xs text-neutral-500">{label}</div>
              </div>
            ))}
          </div>
          <div className="mt-3 grid gap-4 text-sm sm:grid-cols-3">
            <div>
              <h3 className="mb-1 text-xs font-semibold uppercase text-neutral-400">Issues by scope</h3>
              {Object.entries(overview.issues.byScope).map(([k, v]) => (
                <p key={k} className="flex justify-between">
                  <span className="capitalize">{k}</span>
                  <b>{v}</b>
                </p>
              ))}
            </div>
            <div>
              <h3 className="mb-1 text-xs font-semibold uppercase text-neutral-400">Issues by status</h3>
              {Object.entries(overview.issues.byStatus).map(([k, v]) => (
                <p key={k} className="flex justify-between">
                  <span>{k}</span>
                  <b>{v}</b>
                </p>
              ))}
            </div>
            <div>
              <h3 className="mb-1 text-xs font-semibold uppercase text-neutral-400">Top regions (signups)</h3>
              {overview.signupsPerRegion.slice(0, 5).map((r) => (
                <p key={r.name} className="flex justify-between">
                  <span>{r.name}</span>
                  <b>{r.registeredUsers}</b>
                </p>
              ))}
              <p className="mt-2 flex justify-between text-xs text-neutral-500">
                <span>Quorum met rate</span>
                <b>{overview.polls.quorumMetRate !== null ? `${Math.round(overview.polls.quorumMetRate * 100)}%` : '—'}</b>
              </p>
            </div>
          </div>
        </section>
      )}

      <section className="rounded-lg border border-neutral-200 bg-white p-4">
        <h2 className="mb-3 font-semibold">Users</h2>
        <div className="mb-3 flex gap-2">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by handle…"
            className="flex-1 rounded-md border border-neutral-300 p-2 text-sm"
          />
          <button onClick={() => void search(q)} className="rounded-md bg-neutral-800 px-4 py-2 text-sm font-semibold text-white">
            Search
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-neutral-400">
              <tr>
                <th className="py-1 pr-3">Handle</th>
                <th className="py-1 pr-3">Tier</th>
                <th className="py-1 pr-3">Credibility</th>
                <th className="py-1 pr-3">Roles</th>
                <th className="py-1 pr-3">Status</th>
                <th className="py-1">Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-t border-neutral-100">
                  <td className="py-1.5 pr-3 font-medium">{u.handle}</td>
                  <td className="py-1.5 pr-3">{u.verificationTier}</td>
                  <td className="py-1.5 pr-3 capitalize">{u.credibilityLevel}</td>
                  <td className="py-1.5 pr-3">{u.roles.filter((r) => r !== 'citizen').join(', ') || '—'}</td>
                  <td className="py-1.5 pr-3">{u.status}</td>
                  <td className="flex gap-1 py-1.5 text-xs">
                    <button
                      onClick={() =>
                        void act(() =>
                          api(`/admin/users/${u.id}/role`, {
                            method: 'POST',
                            body: { role: 'moderator', grant: !u.roles.includes('moderator') },
                          }),
                        )
                      }
                      className="rounded border border-neutral-300 px-2 py-0.5"
                    >
                      {u.roles.includes('moderator') ? 'Revoke mod' : 'Make mod'}
                    </button>
                    <button
                      onClick={() =>
                        void act(() =>
                          api(`/admin/users/${u.id}/suspend`, { method: 'POST', body: { suspend: u.status === 'active' } }),
                        )
                      }
                      className={`rounded px-2 py-0.5 font-semibold text-white ${u.status === 'active' ? 'bg-rose-600' : 'bg-emerald-700'}`}
                    >
                      {u.status === 'active' ? 'Suspend' : 'Reinstate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <QuorumSettings onError={setError} />
    </main>
  );
}

function QuorumSettings({ onError }: { onError: (msg: string | null) => void }) {
  const [loc, setLoc] = useState({ minTotalVotes: 1000, minVerifiedVotes: 100, minActiveAreaShare: 0.3 });
  const [nat, setNat] = useState({ minTotalVotes: 25000, minVerifiedVotes: 2500, minDistinctRegions: 10 });
  const [saved, setSaved] = useState(false);

  async function save() {
    onError(null);
    setSaved(false);
    try {
      await api('/admin/quorum-defaults', {
        method: 'PATCH',
        body: { location: loc, national: { ...nat, breadthLevel: 'state' } },
      });
      setSaved(true);
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Save failed');
    }
  }

  const num = (v: string) => Number(v) || 0;
  return (
    <section className="rounded-lg border border-neutral-200 bg-white p-4">
      <h2 className="mb-3 font-semibold">Quorum defaults (new polls)</h2>
      <div className="grid gap-4 text-sm sm:grid-cols-2">
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase text-neutral-400">Location polls</h3>
          <label className="block">
            Min total votes
            <input type="number" value={loc.minTotalVotes} onChange={(e) => setLoc({ ...loc, minTotalVotes: num(e.target.value) })} className="mt-0.5 w-full rounded border border-neutral-300 p-1.5" />
          </label>
          <label className="block">
            Min verified (L2) votes
            <input type="number" value={loc.minVerifiedVotes} onChange={(e) => setLoc({ ...loc, minVerifiedVotes: num(e.target.value) })} className="mt-0.5 w-full rounded border border-neutral-300 p-1.5" />
          </label>
          <label className="block">
            Min active-area share (0–1)
            <input type="number" step="0.05" value={loc.minActiveAreaShare} onChange={(e) => setLoc({ ...loc, minActiveAreaShare: Number(e.target.value) })} className="mt-0.5 w-full rounded border border-neutral-300 p-1.5" />
          </label>
        </div>
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase text-neutral-400">National polls</h3>
          <label className="block">
            Min total votes
            <input type="number" value={nat.minTotalVotes} onChange={(e) => setNat({ ...nat, minTotalVotes: num(e.target.value) })} className="mt-0.5 w-full rounded border border-neutral-300 p-1.5" />
          </label>
          <label className="block">
            Min verified (L2) votes
            <input type="number" value={nat.minVerifiedVotes} onChange={(e) => setNat({ ...nat, minVerifiedVotes: num(e.target.value) })} className="mt-0.5 w-full rounded border border-neutral-300 p-1.5" />
          </label>
          <label className="block">
            Min distinct states/UTs (breadth)
            <input type="number" value={nat.minDistinctRegions} onChange={(e) => setNat({ ...nat, minDistinctRegions: num(e.target.value) })} className="mt-0.5 w-full rounded border border-neutral-300 p-1.5" />
          </label>
        </div>
      </div>
      <button onClick={() => void save()} className="mt-3 rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">
        Save quorum defaults
      </button>
      {saved && <span className="ml-2 text-sm text-emerald-700">✓ Saved</span>}
    </section>
  );
}
