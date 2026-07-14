import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { apiGet } from '../../../../../lib/server-api';
import type { IssueDto, PollDto } from '../../../../../lib/types';
import { QuorumProgress } from '../../../../../components/quorum-progress';
import { VotePanel } from '../../../../../components/vote-panel';
import { ParticipationBadge, ScopeBadge, StatusBadge } from '../../../../../components/badges';
import { formatDate } from '../../../../../lib/format';

interface Params {
  slug: string;
  pollId: string;
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { pollId } = await params;
  const data = await apiGet<{ poll: PollDto }>(`/polls/${pollId}`);
  return { title: data?.poll.question ?? 'Poll' };
}

export default async function PollPage({ params }: { params: Promise<Params> }) {
  const { slug, pollId } = await params;
  const [pollData, issueData] = await Promise.all([
    apiGet<{ poll: PollDto }>(`/polls/${pollId}`),
    apiGet<{ issue: IssueDto }>(`/issues/${slug}`),
  ]);
  if (!pollData || !issueData) notFound();
  const poll = pollData.poll;
  const issue = issueData.issue;

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <Link href={`/issues/${slug}`} className="text-sm text-emerald-700 hover:underline">
        ← {issue.title}
      </Link>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <ScopeBadge scope={poll.scope} locationName={issue.location?.geoUnit?.name} />
        <StatusBadge status={issue.status} />
        <span className="text-xs text-neutral-400">
          {poll.status === 'open' ? `Open until ${formatDate(poll.endsAt)}` : `Closed ${formatDate(poll.endsAt)}`}
        </span>
      </div>
      <h1 className="mt-2 text-2xl font-bold leading-tight">{poll.question}</h1>
      <div className="mt-2">
        <ParticipationBadge
          total={poll.resultsSnapshot?.totalVotes ?? poll.participation.totalVotes}
          verified={poll.resultsSnapshot?.verifiedVotes ?? poll.participation.verifiedVotes}
          regions={
            poll.scope === 'national'
              ? (poll.resultsSnapshot?.distinctRegions ?? poll.participation.distinctRegions)
              : null
          }
        />
      </div>
      {poll.scope !== 'national' && (
        <p className="mt-1 text-xs text-neutral-400">
          Voting is limited to citizens whose declared location falls inside this poll’s area.
        </p>
      )}
      {poll.scope === 'national' && (
        <p className="mt-1 text-xs text-neutral-400">
          National poll — every verified (L1+) citizen in the country can vote, with or without a declared
          location.
        </p>
      )}

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <div className="rounded-lg border border-neutral-200 bg-white p-4">
          <VotePanel poll={poll} />
        </div>
        <QuorumProgress poll={poll} />
      </div>
    </main>
  );
}
