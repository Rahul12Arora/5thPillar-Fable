import { activityStats } from '../users/service.js';
import { issuesBreakdown } from '../issues/service.js';
import { pollStats } from '../polls/service.js';
import { signupsPerState } from '../geo/service.js';

/** §6 GET /admin/analytics/overview — aggregates only, never row-level (§8). */
export async function analyticsOverview() {
  const [activity, issues, polls, regions] = await Promise.all([
    activityStats(),
    issuesBreakdown(),
    pollStats(),
    signupsPerState(),
  ]);
  return { activity, issues, polls, signupsPerRegion: regions };
}
