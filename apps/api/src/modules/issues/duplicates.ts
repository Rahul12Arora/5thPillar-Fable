import { Types } from 'mongoose';
import { Issue, type IssueDoc } from './model.js';
import { haversineMeters, textSimilarity } from './similarity.js';

/**
 * §7.2 thresholds: national/untagged issues are deduped MORE conservatively
 * (text only — no location to disambiguate), located issues combine text with
 * a 500 m same-category proximity signal.
 */
const TEXT_THRESHOLD_LOCATED = 0.45;
const TEXT_THRESHOLD_NATIONAL = 0.6;
const GEO_RADIUS_METERS = 500;
const GEO_BONUS = 0.25;

export interface DuplicateHit {
  issue: IssueDoc;
  score: number;
  textSim: number;
  distanceMeters: number | null;
}

const ACTIVE_STATUSES = ['REPORTED', 'COMMUNITY_VERIFIED', 'CONSENSUS_BUILDING', 'MANDATED'];

export async function findDuplicates(input: {
  title: string;
  categoryId: string;
  point: [number, number] | null; // [lng, lat]
}): Promise<DuplicateHit[]> {
  const candidates = new Map<string, IssueDoc>();

  // Text candidates: always run (same category, active states, recent first).
  const textPool = await Issue.find({
    categoryId: new Types.ObjectId(input.categoryId),
    status: { $in: ACTIVE_STATUSES },
    deletedAt: null,
  })
    .sort({ createdAt: -1 })
    .limit(300);
  for (const issue of textPool) candidates.set(issue.id as string, issue);

  // Geo candidates: only when the new issue is location-tagged with a point.
  if (input.point) {
    const nearby = await Issue.find({
      categoryId: new Types.ObjectId(input.categoryId),
      status: { $in: ACTIVE_STATUSES },
      deletedAt: null,
      'location.point': {
        $near: {
          $geometry: { type: 'Point', coordinates: input.point },
          $maxDistance: GEO_RADIUS_METERS,
        },
      },
    }).limit(50);
    for (const issue of nearby) candidates.set(issue.id as string, issue);
  }

  const threshold = input.point ? TEXT_THRESHOLD_LOCATED : TEXT_THRESHOLD_NATIONAL;
  const hits: DuplicateHit[] = [];

  for (const issue of candidates.values()) {
    const textSim = textSimilarity(input.title, issue.title);
    let distanceMeters: number | null = null;
    let score = textSim;
    // Mongoose materializes nested paths, so check coordinates, not the subdoc.
    const candidatePoint = issue.location?.point?.coordinates;
    if (input.point && candidatePoint?.length === 2) {
      distanceMeters = Math.round(haversineMeters(input.point, candidatePoint));
      if (distanceMeters <= GEO_RADIUS_METERS) score += GEO_BONUS;
    }
    if (score >= threshold) hits.push({ issue, score, textSim, distanceMeters });
  }

  return hits.sort((a, b) => b.score - a.score).slice(0, 5);
}
