import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { apiGet } from '../../../lib/server-api';
import type { GeoUnitDto, IssueDto } from '../../../lib/types';
import { IssueCard } from '../../../components/issue-card';
import { formatCount, SCOPE_LABELS } from '../../../lib/format';

export const revalidate = 120; // ISR (§9)

interface Params {
  geoUnitId: string;
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { geoUnitId } = await params;
  const data = await apiGet<{ unit: GeoUnitDto }>(`/geo/units/${geoUnitId}`, { revalidate: 120 });
  return { title: data ? `${data.unit.name} — Region` : 'Region' };
}

export default async function RegionPage({ params }: { params: Promise<Params> }) {
  const { geoUnitId } = await params;
  const data = await apiGet<{ unit: GeoUnitDto }>(`/geo/units/${geoUnitId}`, { revalidate: 120 });
  if (!data) notFound();
  const unit = data.unit;

  const [children, issues, mandated] = await Promise.all([
    apiGet<{ units: GeoUnitDto[] }>(`/geo/units?parentId=${unit.id}`, { revalidate: 120 }),
    apiGet<{ issues: IssueDto[] }>(`/issues?geoUnitId=${unit.id}&sort=most_supported&limit=10`, { revalidate: 120 }),
    apiGet<{ issues: IssueDto[] }>(`/issues?geoUnitId=${unit.id}&status=MANDATED&limit=5`, { revalidate: 120 }),
  ]);

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <p className="text-xs uppercase tracking-wide text-neutral-400">{SCOPE_LABELS[unit.level] ?? unit.level}</p>
      <h1 className="text-3xl font-bold">{unit.name}</h1>

      <div className="mt-4 grid grid-cols-3 gap-3 sm:max-w-md">
        {[
          [unit.stats.registeredUsers, 'Citizens'],
          [unit.stats.l2Users, 'Verified residents'],
          [unit.stats.activeUsers30d, 'Active (30d)'],
        ].map(([value, label]) => (
          <div key={label as string} className="rounded-lg border border-neutral-200 bg-white p-3 text-center">
            <div className="text-xl font-bold text-emerald-700">{formatCount(value as number)}</div>
            <div className="text-xs text-neutral-500">{label}</div>
          </div>
        ))}
      </div>

      {(children?.units.length ?? 0) > 0 && (
        <div className="mt-6">
          <h2 className="mb-2 text-sm font-semibold text-neutral-600">Areas inside {unit.name}</h2>
          <div className="flex flex-wrap gap-2">
            {children!.units.map((child) => (
              <Link
                key={child.id}
                href={`/regions/${child.id}`}
                className="rounded-full border border-neutral-200 bg-white px-3 py-1 text-sm hover:border-emerald-300"
              >
                {child.name}
              </Link>
            ))}
          </div>
        </div>
      )}

      {(mandated?.issues.length ?? 0) > 0 && (
        <div className="mt-8">
          <h2 className="mb-3 text-lg font-bold">Recent mandates</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {mandated!.issues.map((issue) => (
              <IssueCard key={issue.id} issue={issue} />
            ))}
          </div>
        </div>
      )}

      <div className="mt-8">
        <h2 className="mb-3 text-lg font-bold">Active issues</h2>
        {!issues || issues.issues.length === 0 ? (
          <p className="rounded-lg border border-dashed border-neutral-300 bg-white py-10 text-center text-neutral-500">
            No issues reported in {unit.name} yet.{' '}
            <Link href="/report" className="font-medium text-emerald-700 hover:underline">
              Raise the first →
            </Link>
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {issues.issues.map((issue) => (
              <IssueCard key={issue.id} issue={issue} />
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
