'use client';

import { useState } from 'react';
import { api, ApiError, getToken } from '../lib/client-api';

const REASONS = ['spam', 'abuse', 'misinformation', 'off_topic', 'privacy_violation', 'other'] as const;

export function FlagButton({ targetType, targetId }: { targetType: 'issue' | 'comment'; targetId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<(typeof REASONS)[number]>('spam');
  const [state, setState] = useState<'idle' | 'sent' | 'error'>('idle');
  if (typeof window !== 'undefined' && !getToken()) return null;

  async function submit() {
    try {
      await api('/flags', { method: 'POST', body: { targetType, targetId, reason } });
      setState('sent');
    } catch (err) {
      setState(err instanceof ApiError && err.status === 409 ? 'sent' : 'error');
    } finally {
      setOpen(false);
    }
  }

  if (state === 'sent') return <span className="text-xs text-neutral-400">✓ Reported</span>;
  return (
    <span className="relative text-xs">
      <button onClick={() => setOpen(!open)} className="text-neutral-400 hover:text-rose-600">
        ⚑ Report
      </button>
      {open && (
        <span className="absolute right-0 top-6 z-10 flex w-44 flex-col gap-1 rounded-md border border-neutral-200 bg-white p-2 shadow-lg">
          <select
            value={reason}
            onChange={(e) => setReason(e.target.value as (typeof REASONS)[number])}
            className="rounded border border-neutral-200 p-1 text-xs"
          >
            {REASONS.map((r) => (
              <option key={r} value={r}>
                {r.replaceAll('_', ' ')}
              </option>
            ))}
          </select>
          <button onClick={() => void submit()} className="rounded bg-rose-600 py-1 text-xs font-semibold text-white">
            Submit report
          </button>
        </span>
      )}
      {state === 'error' && <span className="ml-1 text-rose-600">failed</span>}
    </span>
  );
}
