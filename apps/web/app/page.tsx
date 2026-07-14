import Link from 'next/link';
import { apiGet } from '../lib/server-api';
import type { IssueDto, StatsOverviewDto } from '../lib/types';
import { IssueCard } from '../components/issue-card';
import { formatCount } from '../lib/format';

export const revalidate = 60; // ISR (§9)

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div className="rounded-lg border border-neutral-200 bg-white p-4 text-center">
      <div className="text-2xl font-bold text-emerald-700">{formatCount(value)}</div>
      <div className="text-xs text-neutral-500">{label}</div>
    </div>
  );
}

export default async function LandingPage() {
  const [stats, national, local] = await Promise.all([
    apiGet<StatsOverviewDto>('/stats/overview', { revalidate: 60 }),
    apiGet<{ issues: IssueDto[] }>('/issues?scope=national&sort=most_supported&limit=2', { revalidate: 60 }),
    apiGet<{ issues: IssueDto[] }>('/issues?scope=ward&sort=most_supported&limit=1', { revalidate: 60 }),
  ]);
  const featured = [...(national?.issues ?? []), ...(local?.issues ?? [])].slice(0, 3);

  return (
    <main>
      <section className="border-b border-neutral-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-16 text-center">
          <p className="text-sm font-semibold uppercase tracking-widest text-emerald-700">Fifth Pillar of Democracy</p>
          <h1 className="mx-auto mt-3 max-w-3xl text-4xl font-bold leading-tight sm:text-5xl">
            Scattered opinion in. <span className="text-emerald-700">Verified public consensus</span> out.
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-neutral-600">
            Raise issues — a broken footpath in your ward or a national policy — validate them with fellow
            citizens, vote in structured polls, and build a permanent public record nobody can quietly ignore.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/report" className="rounded-md bg-emerald-700 px-6 py-3 font-semibold text-white hover:bg-emerald-800">
              Raise an issue
            </Link>
            <Link href="/issues" className="rounded-md border border-neutral-300 px-6 py-3 font-semibold hover:bg-neutral-50">
              Explore issues
            </Link>
          </div>
          <p className="mt-4 text-xs text-neutral-400">
            Fully pseudonymous. Your phone number verifies you once — it is never shown to anyone.
          </p>
        </div>
      </section>

      {stats && (
        <section className="mx-auto -mt-8 max-w-4xl px-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Stat value={stats.issues} label="Issues raised" />
            <Stat value={stats.citizens} label="Verified citizens" />
            <Stat value={stats.activePolls} label="Active polls" />
            <Stat value={stats.regionsCovered} label="Regions covered" />
            <Stat value={stats.mandated} label="Mandates recorded" />
          </div>
        </section>
      )}

      {featured.length > 0 && (
        <section className="mx-auto max-w-6xl px-4 py-12">
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="text-xl font-bold">Live right now</h2>
            <Link href="/issues" className="text-sm font-medium text-emerald-700 hover:underline">
              All issues →
            </Link>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {featured.map((issue) => (
              <IssueCard key={issue.id} issue={issue} />
            ))}
          </div>
        </section>
      )}

      <section className="border-t border-neutral-200 bg-white py-12">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="mb-6 text-center text-xl font-bold">How it works</h2>
          <div className="grid gap-6 text-sm sm:grid-cols-4">
            {[
              ['📣', 'Report', 'Describe the issue. Tag a location — or leave it blank to raise it nationally.'],
              ['👥', 'Verify', 'Fellow citizens confirm they face it too. Ten confirmations make it community-verified.'],
              ['🗳️', 'Vote', 'Structured polls with strict quorums measure real consensus. Votes are secret.'],
              ['📜', 'Record', 'Every step lands on a permanent public timeline. Silence from authorities is visible too.'],
            ].map(([icon, title, text]) => (
              <div key={title} className="text-center">
                <div className="text-3xl">{icon}</div>
                <h3 className="mt-2 font-semibold">{title}</h3>
                <p className="mt-1 text-neutral-500">{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
