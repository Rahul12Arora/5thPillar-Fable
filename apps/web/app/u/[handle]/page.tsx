import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { apiGet } from '../../../lib/server-api';
import type { PublicProfileDto } from '../../../lib/types';
import { CredibilityBadge, VerificationBadge } from '../../../components/badges';
import { formatDate } from '../../../lib/format';

interface Params {
  handle: string;
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { handle } = await params;
  return { title: `@${handle}` };
}

/** §8.4: handle, generated avatar, credibility, coarse location, counts. Nothing else, ever. */
export default async function ProfilePage({ params }: { params: Promise<Params> }) {
  const { handle } = await params;
  const data = await apiGet<{ user: PublicProfileDto }>(`/users/${handle}`);
  if (!data) notFound();
  const user = data.user;

  return (
    <main className="mx-auto max-w-2xl px-4 py-12">
      <div className="flex items-center gap-4">
        <div
          className="flex h-16 w-16 items-center justify-center rounded-full text-2xl font-bold text-white"
          style={{ background: `hsl(${parseInt(user.avatarSeed.slice(0, 6), 16) % 360 || 150} 65% 40%)` }}
          aria-hidden
        >
          {user.handle.slice(0, 1).toUpperCase()}
        </div>
        <div>
          <h1 className="text-2xl font-bold">{user.handle}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-neutral-500">
            <CredibilityBadge level={user.credibilityLevel} />
            {user.verificationTier === 'L2' && <VerificationBadge />}
            {user.locationName && <span>📍 {user.locationName}</span>}
            <span>Joined {formatDate(user.joinedAt)}</span>
          </div>
        </div>
      </div>

      <div className="mt-8 grid grid-cols-3 gap-3">
        {[
          [user.contributions.issues, 'Issues raised'],
          [user.contributions.confirmations, 'Confirmations'],
          [user.contributions.comments, 'Comments'],
        ].map(([value, label]) => (
          <div key={label as string} className="rounded-lg border border-neutral-200 bg-white p-4 text-center">
            <div className="text-xl font-bold">{value as number}</div>
            <div className="text-xs text-neutral-500">{label}</div>
          </div>
        ))}
      </div>

      <p className="mt-8 text-center text-xs text-neutral-400">
        Every citizen on Fifth Pillar is pseudonymous. Real identities are never displayed.
      </p>
    </main>
  );
}
