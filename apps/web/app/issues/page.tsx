import type { Metadata } from 'next';
import { Suspense } from 'react';
import { apiGet } from '../../lib/server-api';
import type { CategoryDto, IssueDto } from '../../lib/types';
import { IssueCard } from '../../components/issue-card';
import { ScopeSwitcher } from '../../components/scope-switcher';
import { IssueMap } from '../../components/issue-map';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Explore issues' };

type Search = Record<string, string | string[] | undefined>;

function str(v: string | string[] | undefined): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

export default async function IssuesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const view = str(sp.view);
  const query = new URLSearchParams();
  for (const key of ['scope', 'geoUnitId', 'category', 'status', 'sort', 'cursor'] as const) {
    const v = str(sp[key]);
    if (v) query.set(key, v);
  }
  if (!query.has('sort')) query.set('sort', 'new');
  query.set('limit', '20');

  const [data, cats] = await Promise.all([
    view === 'map' ? null : apiGet<{ issues: IssueDto[]; nextCursor: string | null }>(`/issues?${query.toString()}`),
    apiGet<{ categories: CategoryDto[] }>('/categories', { revalidate: 300 }),
  ]);

  const filterLink = (key: string, value: string | null, label: string, active: boolean) => {
    const q = new URLSearchParams(query.toString());
    q.delete('cursor');
    if (value === null) q.delete(key);
    else q.set(key, value);
    return (
      <Link
        key={`${key}:${label}`}
        href={`/issues?${q.toString()}`}
        className={`rounded-full px-3 py-1 text-xs ${active ? 'bg-neutral-800 text-white' : 'bg-white text-neutral-600 border border-neutral-200 hover:bg-neutral-100'}`}
      >
        {label}
      </Link>
    );
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Issues</h1>
        <Suspense>
          <ScopeSwitcher />
        </Suspense>
      </div>

      {view === 'map' ? (
        <>
          <p className="mb-3 text-sm text-neutral-500">
            The map shows location-tagged issues only — national issues have no pin by design.
          </p>
          <IssueMap />
        </>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap gap-2">
            {filterLink('sort', 'new', 'Newest', str(sp.sort) !== 'most_supported' && str(sp.sort) !== 'trending')}
            {filterLink('sort', 'trending', 'Trending', str(sp.sort) === 'trending')}
            {filterLink('sort', 'most_supported', 'Most supported', str(sp.sort) === 'most_supported')}
            <span className="mx-1 text-neutral-300">|</span>
            {filterLink('category', null, 'All categories', !str(sp.category))}
            {(cats?.categories ?? []).slice(0, 8).map((c) => filterLink('category', c.key, c.label, str(sp.category) === c.key))}
          </div>

          {!data || data.issues.length === 0 ? (
            <div className="rounded-lg border border-dashed border-neutral-300 bg-white py-16 text-center">
              <p className="text-neutral-500">No issues match these filters yet.</p>
              <Link href="/report" className="mt-2 inline-block font-medium text-emerald-700 hover:underline">
                Be the first to raise one →
              </Link>
            </div>
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-2">
                {data.issues.map((issue) => (
                  <IssueCard key={issue.id} issue={issue} />
                ))}
              </div>
              {data.nextCursor && (
                <div className="mt-6 text-center">
                  {filterLink('cursor', data.nextCursor, 'Load more →', false)}
                </div>
              )}
            </>
          )}
        </>
      )}
    </main>
  );
}
