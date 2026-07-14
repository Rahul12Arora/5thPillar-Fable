export function formatCount(n: number): string {
  return new Intl.NumberFormat('en-IN').format(n);
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function daysSince(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
}

/** "1,342 votes · 317 verified" (+ " · 22 regions" for national). */
export function participationLabel(total: number, verified: number, regions?: number | null): string {
  const base = `${formatCount(total)} votes · ${formatCount(verified)} verified`;
  return regions != null ? `${base} · ${formatCount(regions)} regions` : base;
}

export const STATUS_LABELS: Record<string, string> = {
  REPORTED: 'Reported',
  COMMUNITY_VERIFIED: 'Community verified',
  CONSENSUS_BUILDING: 'Consensus building',
  MANDATED: 'Mandated',
  REJECTED: 'Rejected',
  MERGED: 'Merged',
  ARCHIVED: 'Archived',
};

export const SCOPE_LABELS: Record<string, string> = {
  national: 'National',
  state: 'State',
  city: 'City',
  zone: 'Zone',
  ward: 'Ward',
};
