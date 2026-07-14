import { ImageResponse } from 'next/og';
import { apiGet } from '../../../lib/server-api';
import type { IssueDto } from '../../../lib/types';
import { participationLabel, SCOPE_LABELS, STATUS_LABELS } from '../../../lib/format';

export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

/** §9: share card optimized for WhatsApp/Reddit previews. */
export default async function OgImage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await apiGet<{ issue: IssueDto }>(`/issues/${slug}`);
  const issue = data?.issue;

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: 64,
          background: 'linear-gradient(135deg, #ecfdf5 0%, #ffffff 60%)',
          fontFamily: 'sans-serif',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{ fontSize: 28, fontWeight: 700, color: '#047857' }}>Fifth Pillar of Democracy</div>
          {issue && (
            <div
              style={{
                fontSize: 22,
                padding: '6px 18px',
                borderRadius: 999,
                background: issue.status === 'MANDATED' ? '#d1fae5' : '#f5f5f5',
                color: issue.status === 'MANDATED' ? '#065f46' : '#404040',
              }}
            >
              {STATUS_LABELS[issue.status] ?? issue.status}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div style={{ fontSize: 54, fontWeight: 700, color: '#111', lineHeight: 1.15 }}>
            {issue ? issue.title.slice(0, 120) : 'Issue not found'}
          </div>
          {issue && (
            <div style={{ fontSize: 28, color: '#525252', display: 'flex', gap: 24 }}>
              <span>
                {issue.scope === 'national'
                  ? '🇮🇳 National issue'
                  : `📍 ${issue.location?.geoUnit?.name ?? SCOPE_LABELS[issue.scope]}`}
              </span>
              <span>👥 {issue.counters.confirmations} confirmations</span>
            </div>
          )}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontSize: 26, color: '#047857', fontWeight: 600 }}>
            {issue && issue.counters.totalVotes > 0
              ? participationLabel(
                  issue.counters.totalVotes,
                  issue.counters.verifiedVotes,
                  issue.scope === 'national' ? issue.counters.distinctRegions : null,
                )
              : 'Add your voice — every issue keeps a permanent public record'}
          </div>
        </div>
      </div>
    ),
    size,
  );
}
