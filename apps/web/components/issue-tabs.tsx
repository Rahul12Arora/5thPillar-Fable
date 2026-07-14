'use client';

import { useState } from 'react';
import type { MediaDto, PollDto, TimelineEventDto } from '../lib/types';
import { TimelineFeed } from './timeline-feed';
import { PollCard } from './poll-card';
import { EvidenceGallery } from './evidence-gallery';
import { CommentThread } from './comment-thread';

export function IssueTabs({
  issueId,
  slug,
  timeline,
  polls,
  media,
}: {
  issueId: string;
  slug: string;
  timeline: TimelineEventDto[];
  polls: PollDto[];
  media: MediaDto[];
}) {
  const [tab, setTab] = useState<'timeline' | 'polls' | 'discussion'>('timeline');
  const tabs = [
    { key: 'timeline' as const, label: `Timeline (${timeline.length})` },
    { key: 'polls' as const, label: `Polls (${polls.length})` },
    { key: 'discussion' as const, label: 'Discussion' },
  ];
  return (
    <div>
      <div className="mb-4 flex gap-1 border-b border-neutral-200">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`border-b-2 px-4 py-2 text-sm font-medium ${
              tab === t.key ? 'border-emerald-700 text-emerald-800' : 'border-transparent text-neutral-500 hover:text-neutral-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'timeline' && (
        <div>
          <TimelineFeed events={timeline} />
          {media.length > 0 && (
            <div className="mt-6">
              <h3 className="mb-2 text-sm font-semibold text-neutral-800">Evidence</h3>
              <EvidenceGallery media={media} />
            </div>
          )}
        </div>
      )}
      {tab === 'polls' &&
        (polls.length === 0 ? (
          <p className="py-8 text-center text-sm text-neutral-400">
            No polls yet — one opens automatically once enough citizens confirm this issue.
          </p>
        ) : (
          <div className="space-y-3">
            {polls.map((p) => (
              <PollCard key={p.id} poll={p} slug={slug} />
            ))}
          </div>
        ))}
      {tab === 'discussion' && <CommentThread issueId={issueId} />}
    </div>
  );
}
