import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import Link from 'next/link';
import { apiGet } from '../../../lib/server-api';
import type { IssueDto, MediaDto, PollDto, TimelineEventDto } from '../../../lib/types';
import { ParticipationBadge, ScopeBadge, StatusBadge } from '../../../components/badges';
import { IssueTabs } from '../../../components/issue-tabs';
import { FollowButton } from '../../../components/follow-button';
import { FlagButton } from '../../../components/flag-button';
import { daysSince, formatCount, formatDate } from '../../../lib/format';

interface Params {
  slug: string;
}

async function loadIssue(slug: string) {
  return apiGet<{ issue: IssueDto }>(`/issues/${slug}`);
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { slug } = await params;
  const data = await loadIssue(slug);
  if (!data) return { title: 'Issue not found' };
  return {
    title: data.issue.title,
    description: data.issue.description.slice(0, 160),
  };
}

export default async function IssuePage({ params }: { params: Promise<Params> }) {
  const { slug } = await params;
  const data = await loadIssue(slug);
  if (!data) notFound();
  const issue = data.issue;

  // §7.2: merged issues 301 to the surviving issue.
  if (issue.status === 'MERGED' && issue.mergedIntoSlug) {
    permanentRedirect(`/issues/${issue.mergedIntoSlug}`);
  }

  const [timeline, polls, media] = await Promise.all([
    apiGet<{ events: TimelineEventDto[] }>(`/issues/${issue.id}/timeline?limit=50`),
    apiGet<{ polls: PollDto[] }>(`/issues/${issue.id}/polls`),
    apiGet<{ media: MediaDto[] }>(`/issues/${issue.id}/media`),
  ]);

  const noResponseDays = issue.officialResponseAt ? null : daysSince(issue.firstReportedAt);

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <ScopeBadge scope={issue.scope} locationName={issue.location?.geoUnit?.name} />
        <StatusBadge status={issue.status} />
        {issue.category && <span className="text-xs text-neutral-400">{issue.category.label}</span>}
        <span className="ml-auto flex items-center gap-3">
          <FlagButton targetType="issue" targetId={issue.id} />
          <FollowButton issueId={issue.id} />
        </span>
      </div>
      <h1 className="text-2xl font-bold leading-tight sm:text-3xl">{issue.title}</h1>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-neutral-500">
        <span>Reported {formatDate(issue.firstReportedAt)}</span>
        <span>👥 {formatCount(issue.counters.confirmations)} confirmations</span>
        {issue.counters.totalVotes > 0 && (
          <ParticipationBadge
            total={issue.counters.totalVotes}
            verified={issue.counters.verifiedVotes}
            regions={issue.scope === 'national' ? issue.counters.distinctRegions : null}
          />
        )}
        {issue.severityScore !== null && <span>Severity {issue.severityScore}/100</span>}
      </div>

      {noResponseDays !== null && noResponseDays > 0 && (
        <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">
          Day {noResponseDays} — no official response recorded
          {issue.accountableAuthority ? ` from ${issue.accountableAuthority}` : ''}.
        </p>
      )}
      {issue.status === 'MANDATED' && (
        <p className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <b>Mandated:</b> citizens reached documented public consensus on this issue. A mandate is a
          quantified public signal — not a binding legal outcome.
        </p>
      )}

      <p className="mt-4 whitespace-pre-line text-neutral-700">{issue.description}</p>

      {issue.location?.geoUnit && (
        <p className="mt-3 text-sm text-neutral-500">
          Region:{' '}
          <Link href={`/regions/${issue.location.geoUnit.id}`} className="font-medium text-emerald-700 hover:underline">
            {issue.location.geoUnit.name}
          </Link>
        </p>
      )}

      <div className="mt-8">
        <IssueTabs
          issueId={issue.id}
          slug={issue.slug}
          timeline={timeline?.events ?? []}
          polls={polls?.polls ?? []}
          media={media?.media ?? []}
        />
      </div>
    </main>
  );
}
