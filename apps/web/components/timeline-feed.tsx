import type { timelinePayloadSchemas, TimelinePayloadOf } from '@fifth-pillar/shared';
import type { TimelineEventDto } from '../lib/types';
import { STATUS_LABELS, formatCount, formatDate } from '../lib/format';

type P<T extends keyof typeof timelinePayloadSchemas> = TimelinePayloadOf<T>;
function cast<T extends keyof typeof timelinePayloadSchemas>(
  _type: T,
  payload: Record<string, unknown>,
): TimelinePayloadOf<T> {
  return payload as TimelinePayloadOf<T>;
}

/** Typed renderers per eventType (§9). Newest-first display, append-only data. */
function eventContent(e: TimelineEventDto): { icon: string; body: React.ReactNode } {
  switch (e.eventType) {
    case 'ISSUE_REPORTED': {
      const p: P<'ISSUE_REPORTED'> = cast('ISSUE_REPORTED', e.payload);
      return {
        icon: '📣',
        body: (
          <>
            Issue reported as a <b>{p.scope}</b> issue{p.locationName ? <> in {p.locationName}</> : null}.
          </>
        ),
      };
    }
    case 'CONFIRMATION_MILESTONE': {
      const p: P<'CONFIRMATION_MILESTONE'> = cast('CONFIRMATION_MILESTONE', e.payload);
      return { icon: '👥', body: <>{formatCount(p.count)} citizens have confirmed this issue.</> };
    }
    case 'EVIDENCE_ADDED': {
      const p: P<'EVIDENCE_ADDED'> = cast('EVIDENCE_ADDED', e.payload);
      return { icon: '📷', body: <>New {p.kind} evidence added.</> };
    }
    case 'STATUS_CHANGED': {
      const p: P<'STATUS_CHANGED'> = cast('STATUS_CHANGED', e.payload);
      return {
        icon: '🔁',
        body: (
          <>
            Status moved from <b>{STATUS_LABELS[p.from] ?? p.from}</b> to <b>{STATUS_LABELS[p.to] ?? p.to}</b>
            {p.reason ? <> — {p.reason}</> : null}
            {p.to === 'MANDATED' ? (
              <span className="mt-1 block text-xs text-neutral-500">
                A mandate is documented public consensus. It is not a binding legal outcome.
              </span>
            ) : null}
          </>
        ),
      };
    }
    case 'POLL_OPENED': {
      const p: P<'POLL_OPENED'> = cast('POLL_OPENED', e.payload);
      return { icon: '🗳️', body: <>Poll opened: “{p.question}” — closes {formatDate(p.endsAt)}.</> };
    }
    case 'POLL_CLOSED':
      return { icon: '🔒', body: <>Poll closed. Results snapshot follows.</> };
    case 'POLL_RESULT': {
      const p: P<'POLL_RESULT'> = cast('POLL_RESULT', e.payload);
      return {
        icon: '📊',
        body: (
          <>
            Result: {formatCount(p.totalVotes)} votes · {formatCount(p.verifiedVotes)} verified
            {p.distinctRegions != null ? <> · {formatCount(p.distinctRegions)} regions</> : null} — quorum{' '}
            <b>{p.quorumMet ? 'met' : 'not met'}</b>.
            <span className="mt-1 flex flex-wrap gap-2 text-xs text-neutral-500">
              {Object.entries(p.distribution).map(([k, n]) => (
                <span key={k} className="rounded bg-neutral-100 px-1.5 py-0.5">
                  {k}: {formatCount(n)}
                </span>
              ))}
            </span>
          </>
        ),
      };
    }
    case 'OFFICIAL_RESPONSE_LOGGED': {
      const p: P<'OFFICIAL_RESPONSE_LOGGED'> = cast('OFFICIAL_RESPONSE_LOGGED', e.payload);
      return {
        icon: '🏛️',
        body: (
          <>
            Official response logged{p.authority ? <> from {p.authority}</> : null}: {p.summary}
          </>
        ),
      };
    }
    case 'ESCALATION_REMINDER': {
      const p: P<'ESCALATION_REMINDER'> = cast('ESCALATION_REMINDER', e.payload);
      return {
        icon: '⏰',
        body: (
          <span className="font-medium text-amber-700">
            Day {p.day}: no official response recorded{p.authority ? <> from {p.authority}</> : null}.
          </span>
        ),
      };
    }
    case 'MODERATOR_NOTE': {
      const p: P<'MODERATOR_NOTE'> = cast('MODERATOR_NOTE', e.payload);
      return { icon: '📝', body: <>Moderator note: {p.note}</> };
    }
    case 'ISSUE_MERGED':
      return { icon: '🔀', body: <>Merged with a duplicate report of the same issue.</> };
    default:
      return { icon: '•', body: <>{e.eventType}</> };
  }
}

export function TimelineFeed({ events }: { events: TimelineEventDto[] }) {
  if (events.length === 0) {
    return <p className="py-8 text-center text-sm text-neutral-400">No timeline events yet.</p>;
  }
  const newestFirst = [...events].sort((a, b) => b.seq - a.seq);
  return (
    <ol className="relative space-y-0 border-l border-neutral-200 pl-0">
      {newestFirst.map((e) => {
        const { icon, body } = eventContent(e);
        return (
          <li key={e.seq} className="relative ml-4 border-b border-neutral-100 py-3 last:border-0">
            <span className="absolute -left-[25px] top-3.5 flex h-4 w-4 items-center justify-center rounded-full bg-white text-[11px]">
              {icon}
            </span>
            <div className="text-sm text-neutral-700">{body}</div>
            <div className="mt-0.5 text-xs text-neutral-400">
              #{e.seq} · {formatDate(e.at)}
              {e.correctsEventSeq ? ` · corrects #${e.correctsEventSeq}` : ''}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
