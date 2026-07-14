/**
 * §7.3 quorum evaluation — pure functions so the §12.3 pass/fail matrices can
 * exercise every combination. ALL thresholds are required (§3 Decision 2).
 */

export interface LocationQuorumConfig {
  minTotalVotes: number;
  minVerifiedVotes: number;
  minActiveAreaShare: number;
}

export interface NationalQuorumConfig {
  minTotalVotes: number;
  minVerifiedVotes: number;
  minDistinctRegions: number;
}

export interface LocationQuorumResult {
  met: boolean;
  areaShare: number;
  checks: { total: boolean; verified: boolean; areaShare: boolean };
}

/**
 * Location polls: absolute total AND absolute verified AND share of active
 * registered users in the area. A zero/unknown denominator fails the share
 * check (fail closed — never let missing stats mint a mandate).
 */
export function evaluateLocationQuorum(
  config: LocationQuorumConfig,
  observed: { totalVotes: number; verifiedVotes: number; activeUsers30d: number },
): LocationQuorumResult {
  const areaShare = observed.activeUsers30d > 0 ? observed.totalVotes / observed.activeUsers30d : 0;
  const checks = {
    total: observed.totalVotes >= config.minTotalVotes,
    verified: observed.verifiedVotes >= config.minVerifiedVotes,
    areaShare: observed.activeUsers30d > 0 && areaShare >= config.minActiveAreaShare,
  };
  return { met: checks.total && checks.verified && checks.areaShare, areaShare, checks };
}

export interface NationalQuorumResult {
  met: boolean;
  checks: { total: boolean; verified: boolean; breadth: boolean };
}

/**
 * National polls: absolute total AND absolute verified AND geographic breadth
 * (distinct breadthLevel regions among LOCATED voters — voters with no
 * declared location count toward totals but not breadth). No percentage is
 * used at national scope (§3 Decision 2).
 */
export function evaluateNationalQuorum(
  config: NationalQuorumConfig,
  observed: { totalVotes: number; verifiedVotes: number; distinctRegions: number },
): NationalQuorumResult {
  const checks = {
    total: observed.totalVotes >= config.minTotalVotes,
    verified: observed.verifiedVotes >= config.minVerifiedVotes,
    breadth: observed.distinctRegions >= config.minDistinctRegions,
  };
  return { met: checks.total && checks.verified && checks.breadth, checks };
}
