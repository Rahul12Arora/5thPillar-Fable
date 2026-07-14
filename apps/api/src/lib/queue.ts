import { Queue, Worker } from 'bullmq';
import { env, isTest } from '../config/env.js';
import { logger } from './logger.js';

/**
 * Async-work abstraction (§4: all scheduled/async work via BullMQ on Redis).
 * In tests jobs run inline so flows stay deterministic without a broker.
 */
export interface JobPayloads {
  'media.process': { mediaId: string };
  /** Opens scheduled polls whose startsAt passed; closes open polls past endsAt (§7.3). */
  'polls.sweep': Record<string, never>;
  /** Nightly geo-unit stats recompute (§5.4). */
  'geo.stats': Record<string, never>;
  /** §7.7 fan-out: timeline/poll activity → follower notifications (chunked, never inline). */
  'notifications.fanout': {
    issueId: string;
    pref: 'timeline' | 'polls';
    type: string;
    title: string;
    body: string;
    link: string;
  };
  /** §7.7 poll deadline reminders (T-48h / T-6h) to eligible non-voters. */
  'reminders.poll_deadlines': Record<string, never>;
  /** §7.7 escalation milestones (30/60/90/180 days without official response). */
  'reminders.escalations': Record<string, never>;
  /** §7.7 email digests. */
  'digest.daily': Record<string, never>;
  'digest.weekly': Record<string, never>;
  /** §7.8 trending buckets recompute into Redis sorted sets. */
  'trending.recompute': Record<string, never>;
  /** §7.4 velocity/integrity heuristics (tighter at national scope). */
  'integrity.scan': Record<string, never>;
  /** §8.8 purge phoneEncrypted after the deletion retention window. */
  'privacy.purge': Record<string, never>;
}

/** Recurring schedules registered at server boot (dev/prod only). */
export const RECURRING_JOBS: Array<{ name: keyof JobPayloads; everyMs: number }> = [
  { name: 'polls.sweep', everyMs: 60_000 },
  { name: 'geo.stats', everyMs: 24 * 60 * 60 * 1000 },
  { name: 'reminders.poll_deadlines', everyMs: 60 * 60 * 1000 },
  { name: 'reminders.escalations', everyMs: 24 * 60 * 60 * 1000 },
  { name: 'digest.daily', everyMs: 24 * 60 * 60 * 1000 },
  { name: 'digest.weekly', everyMs: 7 * 24 * 60 * 60 * 1000 },
  { name: 'trending.recompute', everyMs: 15 * 60 * 1000 },
  { name: 'integrity.scan', everyMs: 15 * 60 * 1000 },
  { name: 'privacy.purge', everyMs: 24 * 60 * 60 * 1000 },
];

type Processor<K extends keyof JobPayloads> = (data: JobPayloads[K]) => Promise<void>;

const processors = new Map<string, Processor<never>>();
const queues = new Map<string, Queue>();
const workers: Worker[] = [];

export function registerProcessor<K extends keyof JobPayloads>(name: K, fn: Processor<K>): void {
  processors.set(name, fn as Processor<never>);
}

export async function enqueue<K extends keyof JobPayloads>(name: K, data: JobPayloads[K]): Promise<void> {
  if (isTest) {
    const fn = processors.get(name);
    if (!fn) throw new Error(`no processor registered for ${name}`);
    await (fn as Processor<K>)(data);
    return;
  }
  let queue = queues.get(name);
  if (!queue) {
    queue = new Queue(name, { connection: { url: env.REDIS_URL } });
    queues.set(name, queue);
  }
  await queue.add(name, data, { attempts: 3, backoff: { type: 'exponential', delay: 2000 } });
}

/** Start BullMQ workers + recurring schedules (dev/prod server boot). */
export function startWorkers(): void {
  if (isTest) return;
  for (const { name, everyMs } of RECURRING_JOBS) {
    if (!processors.has(name)) continue;
    const queue = queues.get(name) ?? new Queue(name, { connection: { url: env.REDIS_URL } });
    queues.set(name, queue);
    void queue
      .upsertJobScheduler(`${name}-recurring`, { every: everyMs }, { name, data: {} })
      .catch((err) => logger.warn({ err: (err as Error).message, name }, 'failed to schedule recurring job'));
  }
  for (const [name, fn] of processors) {
    const worker = new Worker(
      name,
      async (job) => {
        await (fn as Processor<keyof JobPayloads>)(job.data as JobPayloads[keyof JobPayloads]);
      },
      { connection: { url: env.REDIS_URL, maxRetriesPerRequest: null } },
    );
    worker.on('failed', (job, err) => logger.error({ job: job?.name, err: err.message }, 'job failed'));
    workers.push(worker);
  }
  logger.info({ workers: workers.length }, 'queue workers started');
}

export async function stopWorkers(): Promise<void> {
  await Promise.allSettled(workers.map((w) => w.close()));
}
