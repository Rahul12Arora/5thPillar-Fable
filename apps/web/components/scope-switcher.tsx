'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '../lib/auth';

/** National / My Location / Map (§9). National is the default lens. */
export function ScopeSwitcher() {
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useAuth();
  const view = params.get('view') ?? (params.get('scope') === 'national' ? 'national' : params.get('geoUnitId') ? 'mine' : params.get('scope') ? 'all' : 'national');

  function switchTo(next: 'national' | 'mine' | 'map' | 'all') {
    const q = new URLSearchParams(params.toString());
    q.delete('view');
    q.delete('scope');
    q.delete('geoUnitId');
    if (next === 'national') q.set('scope', 'national');
    if (next === 'map') q.set('view', 'map');
    if (next === 'mine' && user?.location) q.set('geoUnitId', user.location.geoUnitId);
    router.push(`/issues?${q.toString()}`);
  }

  const tab = (key: 'national' | 'mine' | 'map' | 'all', label: string, disabled = false, title?: string) => (
    <button
      key={key}
      onClick={() => switchTo(key)}
      disabled={disabled}
      title={title}
      className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${
        view === key ? 'bg-emerald-700 text-white' : 'bg-white text-neutral-600 hover:bg-neutral-100'
      } disabled:cursor-not-allowed disabled:opacity-40`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-wrap gap-2 rounded-full border border-neutral-200 bg-neutral-50 p-1 w-fit">
      {tab('national', '🇮🇳 National')}
      {tab('mine', '📍 My location', !user?.location, user?.location ? undefined : 'Set an optional location to use this lens')}
      {tab('all', 'All issues')}
      {tab('map', '🗺️ Map')}
    </div>
  );
}
