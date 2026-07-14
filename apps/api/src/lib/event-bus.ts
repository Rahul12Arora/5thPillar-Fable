import { logger } from './logger.js';
import type { GeoMatch, IssueScope, IssueStatus, MediaKind, PollType } from '@fifth-pillar/shared';

/**
 * In-process typed event bus (§4). Cross-module communication goes through
 * here (or BullMQ for async work) — never direct model imports across
 * modules. `emit` awaits all handlers sequentially so request flows stay
 * deterministic; payloads must remain serializable so handlers can later be
 * moved onto queues without change.
 */
export interface DomainEvents {
  'user.registered': { userId: string; phoneCountry: string };
  'user.location_changed': { userId: string; geoUnitId: string | null; level: string | null };
  'issue.reported': {
    issueId: string;
    actorId: string;
    title: string;
    scope: IssueScope;
    categoryKey: string;
    locationName: string | null;
  };
  'issue.status_changed': {
    issueId: string;
    from: IssueStatus;
    to: IssueStatus;
    actorType: 'user' | 'moderator' | 'system';
    actorId: string | null;
    reason: string | null;
  };
  'issue.confirmation_milestone': { issueId: string; count: number };
  'media.processed': {
    mediaId: string;
    issueId: string | null;
    ownerId: string;
    kind: MediaKind;
    geoMatch: GeoMatch;
  };
  'poll.opened': {
    pollId: string;
    issueId: string;
    type: PollType;
    question: string;
    endsAt: string;
    actorId: string | null;
  };
  'poll.closed': {
    pollId: string;
    issueId: string;
  };
  'poll.result': {
    pollId: string;
    issueId: string;
    distribution: Record<string, number>;
    totalVotes: number;
    verifiedVotes: number;
    distinctRegions: number | null;
    quorumMet: boolean;
  };
  'comment.created': {
    issueId: string;
    commentId: string;
    authorId: string;
    parentId: string | null;
  };
  'follow.changed': { issueId: string; delta: 1 | -1 };
  'issue.escalation_due': {
    issueId: string;
    day: number;
    authority: string | null;
  };
  'issue.merged': { fromIssueId: string; intoIssueId: string; actorId: string };
  'issue.official_response': {
    issueId: string;
    summary: string;
    authority: string | null;
    sourceUrl: string | null;
    actorId: string;
  };
  'issue.moderator_note': { issueId: string; note: string; actorId: string };
}

type Handler<K extends keyof DomainEvents> = (payload: DomainEvents[K]) => void | Promise<void>;

class TypedEventBus {
  private readonly handlers = new Map<string, Array<Handler<never>>>();

  async emit<K extends keyof DomainEvents>(event: K, payload: DomainEvents[K]): Promise<void> {
    logger.debug({ event }, 'domain event');
    for (const handler of this.handlers.get(event) ?? []) {
      try {
        await (handler as Handler<K>)(payload);
      } catch (err) {
        logger.error({ err, event }, 'event handler failed');
      }
    }
  }

  on<K extends keyof DomainEvents>(event: K, handler: Handler<K>): void {
    const list = this.handlers.get(event) ?? [];
    list.push(handler as Handler<never>);
    this.handlers.set(event, list);
  }

  /** Test hook: drop all subscriptions (fresh app per suite). */
  reset(): void {
    this.handlers.clear();
  }
}

export const eventBus = new TypedEventBus();
