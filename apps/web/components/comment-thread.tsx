'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, ApiError, getToken } from '../lib/client-api';
import { CredibilityBadge } from './badges';
import { formatDate } from '../lib/format';

interface CommentDto {
  id: string;
  parentId: string | null;
  body: string;
  stance: 'support' | 'oppose' | 'neutral' | null;
  author: { handle: string; avatarSeed: string; credibilityLevel: string } | null;
  counters: { up: number; down: number; replies: number };
  score: number;
  editedAt: string | null;
  createdAt: string;
  removed: boolean;
}

const STANCE_STYLES: Record<string, string> = {
  support: 'bg-emerald-100 text-emerald-800',
  oppose: 'bg-rose-100 text-rose-800',
  neutral: 'bg-neutral-100 text-neutral-600',
};

function StanceChip({ stance }: { stance: string | null }) {
  if (!stance) return null;
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${STANCE_STYLES[stance]}`}>
      {stance}
    </span>
  );
}

function Composer({
  onSubmit,
  withStance,
  placeholder,
  busy,
}: {
  onSubmit: (body: string, stance: string | null) => Promise<void>;
  withStance: boolean;
  placeholder: string;
  busy: boolean;
}) {
  const [body, setBody] = useState('');
  const [stance, setStance] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder={placeholder}
        rows={3}
        className="w-full rounded-md border border-neutral-300 p-2.5 text-sm"
        maxLength={5000}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        {withStance ? (
          <div className="flex gap-1 text-xs">
            {(['support', 'oppose', 'neutral'] as const).map((s) => (
              <button
                key={s}
                onClick={() => setStance(stance === s ? null : s)}
                className={`rounded-full border px-2.5 py-1 capitalize ${
                  stance === s ? STANCE_STYLES[s] + ' border-transparent' : 'border-neutral-200 text-neutral-500'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        ) : (
          <span />
        )}
        <button
          onClick={() => {
            void onSubmit(body, stance).then(() => {
              setBody('');
              setStance(null);
            });
          }}
          disabled={busy || body.trim().length < 2}
          className="rounded-md bg-emerald-700 px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
        >
          Post
        </button>
      </div>
    </div>
  );
}

export function CommentThread({ issueId }: { issueId: string }) {
  const [comments, setComments] = useState<CommentDto[]>([]);
  const [replies, setReplies] = useState<Record<string, CommentDto[]>>({});
  const [sort, setSort] = useState<'top' | 'new'>('top');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const loggedIn = typeof window !== 'undefined' && Boolean(getToken());

  const load = useCallback(
    async (cursor?: string) => {
      const res = await api<{ comments: CommentDto[]; nextCursor: string | null }>(
        `/issues/${issueId}/comments?sort=${sort}${cursor ? `&cursor=${cursor}` : ''}`,
      );
      setComments((prev) => (cursor ? [...prev, ...res.comments] : res.comments));
      setNextCursor(res.nextCursor);
    },
    [issueId, sort],
  );

  useEffect(() => {
    void load().catch(() => undefined);
  }, [load]);

  async function post(body: string, stance: string | null, parentId?: string) {
    setBusy(true);
    setError(null);
    try {
      await api(`/issues/${issueId}/comments`, { method: 'POST', body: { body, stance, parentId } });
      setReplyTo(null);
      if (parentId) {
        const r = await api<{ comments: CommentDto[] }>(`/issues/${issueId}/comments?parentId=${parentId}&sort=new`);
        setReplies((prev) => ({ ...prev, [parentId]: r.comments }));
      } else {
        await load();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not post');
    } finally {
      setBusy(false);
    }
  }

  async function vote(comment: CommentDto, value: 1 | -1) {
    try {
      const res = await api<{ up: number; down: number; score: number }>(`/comments/${comment.id}/vote`, {
        method: 'POST',
        body: { value },
      });
      const patch = (c: CommentDto) => (c.id === comment.id ? { ...c, counters: { ...c.counters, up: res.up, down: res.down }, score: res.score } : c);
      setComments((prev) => prev.map(patch));
      setReplies((prev) => Object.fromEntries(Object.entries(prev).map(([k, v]) => [k, v.map(patch)])));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Vote failed');
    }
  }

  async function loadReplies(parentId: string) {
    const r = await api<{ comments: CommentDto[] }>(`/issues/${issueId}/comments?parentId=${parentId}&sort=new`);
    setReplies((prev) => ({ ...prev, [parentId]: r.comments }));
  }

  function CommentRow({ c, isReply }: { c: CommentDto; isReply?: boolean }) {
    return (
      <div className={`${isReply ? 'ml-8 border-l-2 border-neutral-100 pl-3' : ''} py-3`}>
        <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500">
          {c.author ? (
            <>
              <Link href={`/u/${c.author.handle}`} className="font-medium text-neutral-800 hover:underline">
                {c.author.handle}
              </Link>
              <CredibilityBadge level={c.author.credibilityLevel} />
            </>
          ) : (
            <span className="italic">removed</span>
          )}
          <StanceChip stance={c.stance} />
          <span>{formatDate(c.createdAt)}</span>
          {c.editedAt && <span className="italic">edited</span>}
        </div>
        <p className="mt-1 whitespace-pre-line text-sm text-neutral-800">{c.body}</p>
        <div className="mt-1.5 flex items-center gap-3 text-xs text-neutral-500">
          {loggedIn && !c.removed && (
            <>
              <button onClick={() => void vote(c, 1)} className="hover:text-emerald-700">
                ▲ {c.counters.up}
              </button>
              <button onClick={() => void vote(c, -1)} className="hover:text-rose-600">
                ▼ {c.counters.down}
              </button>
              {!isReply && (
                <button onClick={() => setReplyTo(replyTo === c.id ? null : c.id)} className="hover:text-neutral-800">
                  Reply
                </button>
              )}
            </>
          )}
          {!isReply && c.counters.replies > 0 && !replies[c.id] && (
            <button onClick={() => void loadReplies(c.id)} className="font-medium text-emerald-700">
              Show {c.counters.replies} repl{c.counters.replies === 1 ? 'y' : 'ies'}
            </button>
          )}
        </div>
        {replyTo === c.id && (
          <div className="mt-2">
            <Composer
              onSubmit={(body, stance) => post(body, stance, c.id)}
              withStance={false}
              placeholder="Write a reply…"
              busy={busy}
            />
          </div>
        )}
        {(replies[c.id] ?? []).map((r) => (
          <CommentRow key={r.id} c={r} isReply />
        ))}
      </div>
    );
  }

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <p className="text-xs text-neutral-400">Tag your comment with a stance so consensus is readable at a glance.</p>
        <div className="flex gap-1 text-xs">
          {(['top', 'new'] as const).map((s) => (
            <button
              key={s}
              onClick={() => setSort(s)}
              className={`rounded-full px-3 py-1 capitalize ${sort === s ? 'bg-neutral-800 text-white' : 'bg-neutral-100 text-neutral-600'}`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {loggedIn ? (
        <Composer onSubmit={(body, stance) => post(body, stance)} withStance placeholder="Add to the discussion…" busy={busy} />
      ) : (
        <p className="rounded-md bg-neutral-50 p-3 text-sm">
          <Link href="/onboarding" className="font-medium text-emerald-700 underline">
            Join
          </Link>{' '}
          to take part in the discussion.
        </p>
      )}
      {error && <p className="mt-2 text-sm text-rose-600">{error}</p>}

      <div className="mt-4 divide-y divide-neutral-100">
        {comments.length === 0 ? (
          <p className="py-8 text-center text-sm text-neutral-400">No comments yet — start the discussion.</p>
        ) : (
          comments.map((c) => <CommentRow key={c.id} c={c} />)
        )}
      </div>
      {nextCursor && (
        <button onClick={() => void load(nextCursor)} className="mt-3 w-full rounded-md border border-neutral-200 py-2 text-sm text-neutral-600">
          Load more
        </button>
      )}
    </div>
  );
}
