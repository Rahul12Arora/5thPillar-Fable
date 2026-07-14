'use client';

import { useEffect, useState } from 'react';
import { api } from '../lib/client-api';
import type { GeoUnitDto } from '../lib/types';

export interface PickedLocation {
  geoUnitId?: string;
  lat?: number;
  lng?: number;
  label: string;
}

/**
 * §9: map + search picker with a clear "skip / national" path. Location is
 * never mandatory anywhere in the product.
 */
export function LocationPicker({
  onPick,
  onSkip,
  skipLabel = 'Skip — raise as a national issue',
}: {
  onPick: (loc: PickedLocation) => void;
  onSkip?: () => void;
  skipLabel?: string;
}) {
  const [levels, setLevels] = useState<GeoUnitDto[][]>([]);
  const [selected, setSelected] = useState<GeoUnitDto | null>(null);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api<{ units: GeoUnitDto[] }>('/geo/units?level=state').then((r) => setLevels([r.units])).catch(() => undefined);
  }, []);

  async function drill(depth: number, unit: GeoUnitDto) {
    setSelected(unit);
    setError(null);
    try {
      const r = await api<{ units: GeoUnitDto[] }>(`/geo/units?parentId=${unit.id}`);
      setLevels((prev) => [...prev.slice(0, depth + 1), ...(r.units.length ? [r.units] : [])]);
    } catch {
      setLevels((prev) => prev.slice(0, depth + 1));
    }
  }

  function useMyLocation() {
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude: lat, longitude: lng } = pos.coords;
        try {
          const r = await api<{ ancestry: GeoUnitDto[] }>(`/geo/resolve?lat=${lat}&lng=${lng}`);
          const ward = r.ancestry[0]!;
          onPick({ lat, lng, geoUnitId: ward.id, label: r.ancestry.map((u) => u.name).slice(0, 3).join(', ') });
        } catch {
          setError('Could not match your position to a mapped area — pick manually or skip.');
        } finally {
          setLocating(false);
        }
      },
      () => {
        setError('Location permission denied — pick manually or skip.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  return (
    <div className="space-y-3">
      <button
        onClick={useMyLocation}
        disabled={locating}
        className="w-full rounded-md border border-emerald-600 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
      >
        {locating ? 'Locating…' : '📍 Use my current location'}
      </button>
      <div className="space-y-2">
        <p className="text-xs text-neutral-400">…or pick an area:</p>
        {levels.map((units, depth) => (
          <select
            key={depth}
            className="w-full rounded-md border border-neutral-200 bg-white p-2 text-sm"
            defaultValue=""
            onChange={(e) => {
              const unit = units.find((u) => u.id === e.target.value);
              if (unit) void drill(depth, unit);
            }}
          >
            <option value="" disabled>
              Select {units[0]?.level}…
            </option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        ))}
        {selected && (
          <button
            onClick={() => onPick({ geoUnitId: selected.id, label: selected.name })}
            className="w-full rounded-md bg-emerald-700 py-2 text-sm font-semibold text-white"
          >
            Use “{selected.name}” ({selected.level})
          </button>
        )}
      </div>
      {error && <p className="text-sm text-amber-700">{error}</p>}
      {onSkip && (
        <button onClick={onSkip} className="w-full rounded-md border border-neutral-200 py-2 text-sm text-neutral-600 hover:bg-neutral-50">
          {skipLabel}
        </button>
      )}
    </div>
  );
}
