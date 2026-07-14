import { SCOPE_LABELS, STATUS_LABELS, participationLabel } from '../lib/format';

const STATUS_STYLES: Record<string, string> = {
  REPORTED: 'bg-neutral-100 text-neutral-700',
  COMMUNITY_VERIFIED: 'bg-sky-100 text-sky-800',
  CONSENSUS_BUILDING: 'bg-amber-100 text-amber-800',
  MANDATED: 'bg-emerald-100 text-emerald-800',
  REJECTED: 'bg-rose-100 text-rose-700',
  MERGED: 'bg-violet-100 text-violet-700',
  ARCHIVED: 'bg-neutral-100 text-neutral-500',
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLES[status] ?? 'bg-neutral-100'}`}
      title={status === 'MANDATED' ? 'Documented public consensus — not a legal ruling' : undefined}
    >
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

export function ScopeBadge({ scope, locationName }: { scope: string; locationName?: string | null }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-neutral-200 px-2.5 py-0.5 text-xs text-neutral-600">
      {scope === 'national' ? '🇮🇳 National' : `📍 ${locationName ?? SCOPE_LABELS[scope]}`}
    </span>
  );
}

export function ParticipationBadge({
  total,
  verified,
  regions,
}: {
  total: number;
  verified: number;
  regions?: number | null;
}) {
  return <span className="text-xs text-neutral-500">{participationLabel(total, verified, regions)}</span>;
}

export function CredibilityBadge({ level }: { level: string }) {
  const styles: Record<string, string> = {
    new: 'bg-neutral-100 text-neutral-600',
    trusted: 'bg-sky-100 text-sky-800',
    veteran: 'bg-amber-100 text-amber-800',
  };
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium capitalize ${styles[level] ?? ''}`}>
      {level}
    </span>
  );
}

export function VerificationBadge() {
  return (
    <span
      className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800"
      title="Residency verified (L2)"
    >
      ✓ Verified resident
    </span>
  );
}

export function GeoMatchBadge({ geoMatch }: { geoMatch: string | null }) {
  if (!geoMatch) return null;
  const map: Record<string, { label: string; cls: string }> = {
    inside_scope: { label: '📍 Taken at location', cls: 'bg-emerald-100 text-emerald-800' },
    nearby: { label: '📍 Taken nearby', cls: 'bg-sky-100 text-sky-800' },
    mismatch: { label: 'Location mismatch', cls: 'bg-amber-100 text-amber-800' },
    no_gps: { label: 'No location data', cls: 'bg-neutral-100 text-neutral-500' },
  };
  const item = map[geoMatch];
  if (!item) return null;
  return <span className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-medium ${item.cls}`}>{item.label}</span>;
}
