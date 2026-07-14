'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, getToken } from '../lib/client-api';

export function FollowButton({ issueId }: { issueId: string }) {
  const router = useRouter();
  const [following, setFollowing] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const loggedIn = typeof window !== 'undefined' && Boolean(getToken());

  useEffect(() => {
    if (!loggedIn) {
      setFollowing(false);
      return;
    }
    void api<{ issueIds: string[] }>('/users/me/follows')
      .then((r) => setFollowing(r.issueIds.includes(issueId)))
      .catch(() => setFollowing(false));
  }, [issueId, loggedIn]);

  async function toggle() {
    if (!loggedIn) {
      router.push('/onboarding');
      return;
    }
    setBusy(true);
    try {
      if (following) {
        await api(`/issues/${issueId}/follow`, { method: 'DELETE' });
        setFollowing(false);
      } else {
        await api(`/issues/${issueId}/follow`, { method: 'POST' });
        setFollowing(true);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      onClick={() => void toggle()}
      disabled={busy || following === null}
      className={`rounded-md px-4 py-1.5 text-sm font-semibold transition disabled:opacity-50 ${
        following
          ? 'border border-emerald-600 bg-emerald-50 text-emerald-800'
          : 'bg-emerald-700 text-white hover:bg-emerald-800'
      }`}
    >
      {following ? '✓ Following' : 'Follow'}
    </button>
  );
}
