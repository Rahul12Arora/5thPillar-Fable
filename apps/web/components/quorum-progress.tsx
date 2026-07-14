import type { PollDto } from '../lib/types';
import { formatCount } from '../lib/format';

function Bar({ label, value, target, format }: { label: string; value: number; target: number; format: (n: number) => string }) {
  const pct = Math.min(100, target > 0 ? (value / target) * 100 : 0);
  const met = value >= target && target > 0;
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between text-xs">
        <span className="text-neutral-600">{label}</span>
        <span className={met ? 'font-semibold text-emerald-700' : 'text-neutral-500'}>
          {format(value)} / {format(target)} {met && '✓'}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-neutral-100">
        <div className={`h-full rounded-full ${met ? 'bg-emerald-600' : 'bg-sky-500'}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/**
 * §3 D2: all thresholds required. Area-share variant for location polls,
 * geographic-breadth variant for national polls.
 */
export function QuorumProgress({ poll }: { poll: PollDto }) {
  const p = poll.resultsSnapshot ?? poll.participation;
  const isNational = poll.scope === 'national';
  return (
    <div className="space-y-3 rounded-lg border border-neutral-200 bg-white p-4">
      <h4 className="text-sm font-semibold text-neutral-800">
        Quorum progress <span className="font-normal text-neutral-400">(every threshold must be met)</span>
      </h4>
      <Bar label="Total votes" value={p.totalVotes} target={poll.quorum.minTotalVotes} format={formatCount} />
      <Bar
        label="Votes from verified residents (L2)"
        value={p.verifiedVotes}
        target={poll.quorum.minVerifiedVotes}
        format={formatCount}
      />
      {isNational ? (
        <Bar
          label={`Geographic breadth (distinct ${poll.quorum.breadthLevel ?? 'state'}s among located voters)`}
          value={p.distinctRegions ?? 0}
          target={poll.quorum.minDistinctRegions ?? 0}
          format={formatCount}
        />
      ) : (
        <Bar
          label="Share of active citizens in this area"
          value={Math.round(((('areaShare' in p ? p.areaShare : null) ?? 0) as number) * 1000) / 10}
          target={(poll.quorum.minActiveAreaShare ?? 0) * 100}
          format={(n) => `${n}%`}
        />
      )}
    </div>
  );
}
