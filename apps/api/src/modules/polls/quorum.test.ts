import { describe, expect, it } from 'vitest';
import { evaluateLocationQuorum, evaluateNationalQuorum } from './quorum.js';

/** §12.3 — every pass/fail combination for both scope families. */
describe('location quorum matrix (total / verified / area-share)', () => {
  const config = { minTotalVotes: 100, minVerifiedVotes: 10, minActiveAreaShare: 0.3 };
  // activeUsers30d = 200 ⇒ area-share passes at ≥ 60 votes.
  const cases: Array<{ total: number; verified: number; active: number; met: boolean; name: string }> = [
    { total: 100, verified: 10, active: 200, met: true, name: 'all pass' },
    { total: 99, verified: 10, active: 200, met: false, name: 'total fails' },
    { total: 100, verified: 9, active: 200, met: false, name: 'verified fails' },
    { total: 100, verified: 10, active: 400, met: false, name: 'area-share fails (100/400 < 30%)' },
    { total: 99, verified: 9, active: 200, met: false, name: 'total+verified fail' },
    { total: 99, verified: 10, active: 400, met: false, name: 'total+share fail' },
    { total: 100, verified: 9, active: 400, met: false, name: 'verified+share fail' },
    { total: 50, verified: 5, active: 400, met: false, name: 'all fail' },
  ];
  for (const c of cases) {
    it(c.name, () => {
      const result = evaluateLocationQuorum(config, {
        totalVotes: c.total,
        verifiedVotes: c.verified,
        activeUsers30d: c.active,
      });
      expect(result.met).toBe(c.met);
    });
  }

  it('fails closed when the active-user denominator is unknown/zero', () => {
    const result = evaluateLocationQuorum(config, { totalVotes: 1000, verifiedVotes: 100, activeUsers30d: 0 });
    expect(result.met).toBe(false);
    expect(result.checks.areaShare).toBe(false);
  });
});

describe('national quorum matrix (total / verified / breadth)', () => {
  const config = { minTotalVotes: 100, minVerifiedVotes: 10, minDistinctRegions: 5 };
  const cases: Array<{ total: number; verified: number; regions: number; met: boolean; name: string }> = [
    { total: 100, verified: 10, regions: 5, met: true, name: 'all pass' },
    { total: 99, verified: 10, regions: 5, met: false, name: 'total fails' },
    { total: 100, verified: 9, regions: 5, met: false, name: 'verified fails' },
    { total: 100, verified: 10, regions: 4, met: false, name: 'breadth fails' },
    { total: 99, verified: 9, regions: 5, met: false, name: 'total+verified fail' },
    { total: 99, verified: 10, regions: 4, met: false, name: 'total+breadth fail' },
    { total: 100, verified: 9, regions: 4, met: false, name: 'verified+breadth fail' },
    { total: 1, verified: 0, regions: 1, met: false, name: 'all fail' },
  ];
  for (const c of cases) {
    it(c.name, () => {
      const result = evaluateNationalQuorum(config, {
        totalVotes: c.total,
        verifiedVotes: c.verified,
        distinctRegions: c.regions,
      });
      expect(result.met).toBe(c.met);
    });
  }
});
