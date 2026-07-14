import Link from 'next/link';
import type { IssueDto } from '../lib/types';
import { daysSince, formatCount } from '../lib/format';
import { ParticipationBadge, ScopeBadge, StatusBadge } from './badges';

export function IssueCard({ issue }: { issue: IssueDto }) {
  const noResponseDays = issue.officialResponseAt ? null : daysSince(issue.firstReportedAt);
  return (
    <Link
      href={`/issues/${issue.slug}`}
      className="block rounded-lg border border-neutral-200 bg-white p-4 transition hover:border-emerald-300 hover:shadow-sm"
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <ScopeBadge scope={issue.scope} locationName={issue.location?.geoUnit?.name} />
        <StatusBadge status={issue.status} />
        {issue.category && <span className="text-xs text-neutral-400">{issue.category.label}</span>}
      </div>
      <h3 className="font-semibold leading-snug text-neutral-900">{issue.title}</h3>
      <p className="mt-1 line-clamp-2 text-sm text-neutral-500">{issue.description}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-500">
        <span>👥 {formatCount(issue.counters.confirmations)} confirmations</span>
        {issue.counters.totalVotes > 0 && (
          <ParticipationBadge
            total={issue.counters.totalVotes}
            verified={issue.counters.verifiedVotes}
            regions={issue.scope === 'national' ? issue.counters.distinctRegions : null}
          />
        )}
        {issue.severityScore !== null && <span>Severity {issue.severityScore}/100</span>}
        {noResponseDays !== null && noResponseDays > 0 && (
          <span className="font-medium text-amber-700">Day {noResponseDays} — no official response recorded</span>
        )}
      </div>
    </Link>
  );
}
