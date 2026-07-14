import Link from 'next/link';
import type { PollDto } from '../lib/types';
import { formatDate, participationLabel } from '../lib/format';

/** Open vs closed variants (§9). Distribution appears only on closed polls. */
export function PollCard({ poll, slug }: { poll: PollDto; slug: string }) {
  const snapshot = poll.resultsSnapshot;
  return (
    <Link
      href={`/issues/${slug}/polls/${poll.id}`}
      className="block rounded-lg border border-neutral-200 bg-white p-4 transition hover:border-emerald-300"
    >
      <div className="mb-1 flex items-center gap-2 text-xs">
        <span
          className={`rounded-full px-2 py-0.5 font-semibold ${
            poll.status === 'open'
              ? 'bg-emerald-100 text-emerald-800'
              : poll.status === 'closed'
                ? 'bg-neutral-100 text-neutral-600'
                : 'bg-amber-100 text-amber-800'
          }`}
        >
          {poll.status === 'open' ? '● Live' : poll.status}
        </span>
        <span className="text-neutral-400">
          {poll.status === 'open' ? `closes ${formatDate(poll.endsAt)}` : `closed ${formatDate(poll.endsAt)}`}
        </span>
      </div>
      <h4 className="font-medium text-neutral-900">{poll.question}</h4>
      <p className="mt-1 text-xs text-neutral-500">
        {participationLabel(
          snapshot?.totalVotes ?? poll.participation.totalVotes,
          snapshot?.verifiedVotes ?? poll.participation.verifiedVotes,
          poll.scope === 'national' ? (snapshot?.distinctRegions ?? poll.participation.distinctRegions) : null,
        )}
        {poll.status === 'open' && <span className="ml-2 text-neutral-400">Results hidden until close</span>}
        {snapshot && (
          <span className={`ml-2 font-medium ${snapshot.quorumMet ? 'text-emerald-700' : 'text-neutral-500'}`}>
            {snapshot.quorumMet ? 'Quorum met' : 'Quorum not met'}
          </span>
        )}
      </p>
    </Link>
  );
}
