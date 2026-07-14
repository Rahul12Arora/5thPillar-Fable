import { SEED_CATEGORIES } from '@fifth-pillar/shared';
import { encryptPhone, hashPhone } from '../lib/crypto.js';
import { logger } from '../lib/logger.js';
import { GeoUnit } from '../modules/geo/model.js';
import { recomputeGeoStats } from '../modules/geo/service.js';
import { User } from '../modules/users/model.js';
import { locationStats } from '../modules/users/service.js';
import { Category, Issue } from '../modules/issues/model.js';
import { confirmIssue, createIssue } from '../modules/issues/service.js';
import { registerTimelineListeners } from '../modules/timeline/listeners.js';
import { registerIssueListeners } from '../modules/issues/listeners.js';
import { registerPollListeners } from '../modules/polls/listeners.js';
import { registerNotificationListeners } from '../modules/notifications/listeners.js';
import { Comment } from '../modules/comments/model.js';
import { createComment } from '../modules/comments/service.js';
import { followIssue } from '../modules/follows/service.js';
import { recomputeTrending } from '../modules/issues/trending.js';
import { Poll } from '../modules/polls/model.js';
import { castVote, createPoll } from '../modules/polls/service.js';
import { sweepPolls } from '../modules/polls/closing.js';
import { sha256 } from '../lib/crypto.js';

/** §5.17 category seed — idempotent upsert by key. */
export async function seedCategories(): Promise<void> {
  for (const c of SEED_CATEGORIES) {
    await Category.findOneAndUpdate({ key: c.key }, { $set: c }, { upsert: true });
  }
}

async function demoUser(n: number, opts: { credibility?: 'new' | 'trusted' | 'veteran'; geoUnitCode?: string; roles?: string[] }) {
  const phone = `+9198765000${String(n).padStart(2, '0')}`;
  const existing = await User.findOne({ phoneHash: hashPhone(phone) });
  if (existing) return existing;

  let location = null;
  if (opts.geoUnitCode) {
    const unit = await GeoUnit.findOne({ code: opts.geoUnitCode });
    if (unit) location = { geoUnitId: unit._id, level: unit.level, changedAt: new Date() };
  }
  return User.create({
    handle: `DemoCitizen_${1000 + n}`,
    avatarSeed: `demo${n}`,
    phoneHash: hashPhone(phone),
    phoneEncrypted: encryptPhone(phone),
    phoneCountry: 'IN',
    verificationTier: n % 3 === 0 ? 'L2' : 'L1',
    location,
    roles: opts.roles ?? ['citizen'],
    credibilityLevel: opts.credibility ?? 'new',
    credibilityScore: opts.credibility === 'veteran' ? 250 : opts.credibility === 'trusted' ? 80 : 5,
    lastActiveAt: new Date(), // demo users count as active (area-share denominators)
  });
}

/**
 * §14 M2 acceptance: the demo shows BOTH a national issue (no location) and a
 * ward issue, created through the real service paths so timelines, duplicate
 * checks, and status automation all run for real. Idempotent (skips if the
 * demo issues already exist).
 */
export async function seedDemo(): Promise<void> {
  await seedCategories();

  if (await Issue.exists({ slug: /^review-e20-ethanol/ })) {
    logger.info('seed: demo data already present, skipping');
    return;
  }

  const categories = new Map(
    (await Category.find()).map((c) => [c.key, c.id as string]),
  );

  // Users across tiers, credibility levels, and locations (§12) — including some with no location.
  const veteran = await demoUser(1, { credibility: 'veteran', geoUnitCode: 'BBMP-W186' }); // Koramangala
  const trusted = await demoUser(2, { credibility: 'trusted', geoUnitCode: 'IN-KA' });
  await demoUser(3, { roles: ['citizen', 'moderator'], geoUnitCode: 'BBMP' });
  // Governance roles for the /mod + /admin demo (idempotent for existing DBs).
  await User.updateOne({ handle: 'DemoCitizen_1002' }, { $addToSet: { roles: 'admin' } });
  await User.updateOne({ handle: 'DemoCitizen_1003' }, { $addToSet: { roles: 'moderator' } });
  const locals = [];
  for (let n = 4; n <= 15; n++) {
    // Mix: Koramangala residents, city-level, state-level, and no-location users.
    const geoUnitCode = n <= 9 ? 'BBMP-W186' : n <= 11 ? 'BBMP' : n <= 13 ? 'IN-KA' : undefined;
    locals.push(await demoUser(n, { geoUnitCode }));
  }

  // 1) National issue (no location) — raised by a veteran (§3 Decision 10).
  const national = await createIssue(veteran.id as string, {
    title: 'Review E20 ethanol blending impact on older vehicles',
    description:
      'E20 fuel is now standard at most pumps, but lakhs of pre-2023 vehicles were never designed for it. Owners report reduced mileage and warranty ambiguity. We ask for a documented review of the rollout, transparent compatibility data, and a protection plan for affected owners.',
    categoryId: categories.get('energy_policy')!,
    accountableAuthority: 'Ministry of Petroleum & Natural Gas',
  });

  // 2) Ward issue (Koramangala) with a precise pin → COMMUNITY_VERIFIED via confirmations.
  const ward = await createIssue(veteran.id as string, {
    title: 'Broken footpath slabs on Koramangala 5th Block 80 Feet Road',
    description:
      'Multiple footpath slabs are broken or missing outside the 5th Block market stretch, forcing pedestrians onto the carriageway. Two senior citizens have been injured this month. Needs slab replacement and a drainage fix underneath.',
    categoryId: categories.get('civic_infrastructure')!,
    location: { lat: 12.9352, lng: 77.6245 },
    accountableAuthority: 'BBMP',
  });

  // 3) City issue (Bengaluru, unit-tagged, no pin).
  const bengaluru = await GeoUnit.findOne({ code: 'BBMP' });
  const city = await createIssue(trusted.id as string, {
    title: 'Chronic waterlogging at Silk Board junction every monsoon',
    description:
      'Every monsoon the Silk Board junction floods within 30 minutes of rain, gridlocking the Outer Ring Road for hours. Storm drains are silted and the junction redesign has stalled. We want a published desilting schedule and a completion date for the redesign.',
    categoryId: categories.get('roads_transport')!,
    location: { geoUnitId: bengaluru!.id as string },
    accountableAuthority: 'BBMP / BWSSB',
  });

  // 4) State issue (Karnataka) — raised by a trusted user (§3 Decision 10).
  const karnataka = await GeoUnit.findOne({ code: 'IN-KA' });
  const state = await createIssue(trusted.id as string, {
    title: 'Increase KSRTC bus frequency on rural Karnataka routes',
    description:
      'Villages across northern Karnataka have seen KSRTC frequency cut to one or two buses a day, cutting students and workers off from taluk centres. We ask for a route-wise frequency audit and restoration of essential services.',
    categoryId: categories.get('roads_transport')!,
    location: { geoUnitId: karnataka!.id as string },
    accountableAuthority: 'KSRTC / Karnataka Transport Department',
  });

  if (!national.created || !ward.created || !city.created || !state.created) {
    logger.warn('seed: unexpected duplicate hit while seeding demo issues');
    return;
  }

  // Confirmations: push the ward issue past the verify threshold (10) → COMMUNITY_VERIFIED.
  for (const user of locals.slice(0, 11)) {
    await confirmIssue(ward.issue.id as string, user.id as string, {
      note: 'Walk this stretch daily — it is genuinely dangerous.',
    }).catch(() => undefined);
  }
  // Partial support elsewhere.
  for (const user of locals.slice(0, 6)) {
    await confirmIssue(national.issue.id as string, user.id as string, {}).catch(() => undefined);
  }
  for (const user of locals.slice(6, 10)) {
    await confirmIssue(city.issue.id as string, user.id as string, {}).catch(() => undefined);
  }

  logger.info(
    {
      national: national.issue.slug,
      ward: ward.issue.slug,
      city: city.issue.slug,
      state: state.issue.slug,
    },
    'seed: demo issues created (national + ward + city + state)',
  );
}

/**
 * §12 polls: open national + open location + a CLOSED location poll whose
 * quorum was met, so the demo shows a MANDATED issue with a full timeline.
 * Idempotent (skips if any poll exists). Runs the real vote/close paths.
 */
export async function seedDemoPolls(): Promise<void> {
  if (await Poll.exists({})) {
    logger.info('seed: polls already present, skipping');
    return;
  }
  const nationalIssue = await Issue.findOne({ slug: /^review-e20-ethanol/ });
  const wardIssue = await Issue.findOne({ slug: /^broken-footpath-slabs/ });
  const cityIssue = await Issue.findOne({ slug: /^chronic-waterlogging/ });
  const moderator = await User.findOne({ handle: 'DemoCitizen_1003' });
  if (!nationalIssue || !wardIssue || !cityIssue || !moderator) {
    logger.warn('seed: demo issues missing, cannot seed polls');
    return;
  }

  // Older seeds predate lastActiveAt — mark demo users active, then compute
  // the geo stats that feed area-share denominators (§7.3).
  await User.updateMany({ handle: /^DemoCitizen_/ }, { lastActiveAt: new Date() });
  await recomputeGeoStats(await locationStats());

  const allDemo = await User.find({ handle: /^DemoCitizen_/ }).sort({ handle: 1 });
  const modId = moderator.id as string;

  // Top up confirmations so national + city issues reach COMMUNITY_VERIFIED.
  for (const issue of [nationalIssue, cityIssue]) {
    for (const user of allDemo) {
      if (issue.counters.confirmations >= 10) break;
      const res = await confirmIssue(issue.id as string, user.id as string, {}).catch(() => null);
      if (res) issue.counters.confirmations = res.confirmations;
    }
  }

  // 1) OPEN national binary poll on the E20 issue (default 25000/2500/10 quorum).
  await createPoll(nationalIssue.id as string, modId, {
    type: 'binary',
    question: 'Should the E20 rollout be paused pending a compatibility review for pre-2023 vehicles?',
  });

  // 2) OPEN ward severity poll on the Koramangala footpath issue.
  await createPoll(wardIssue.id as string, modId, {
    type: 'severity_scale',
    question: 'How severe is the footpath damage on the 5th Block stretch?',
  });

  // 3) CLOSED city severity poll (achievable quorum) → drives a MANDATED demo issue.
  const cityPoll = await createPoll(cityIssue.id as string, modId, {
    type: 'severity_scale',
    question: 'How severely does Silk Board waterlogging affect your commute?',
    quorum: { minTotalVotes: 5, minVerifiedVotes: 1, minActiveAreaShare: 0.1 },
  });

  const bengaluru = await GeoUnit.findOne({ code: 'BBMP' });
  const bengaluruIds = new Set<string>([bengaluru!.id as string]);
  const eligible: typeof allDemo = [];
  for (const user of allDemo) {
    if (!user.location) continue;
    const unit = await GeoUnit.findById(user.location.geoUnitId);
    if (!unit) continue;
    // eligible if declared at Bengaluru or below (zone/ward parents chain to BBMP)
    let cursor = unit;
    let inside = bengaluruIds.has(cursor.id as string);
    while (!inside && cursor.parentId) {
      cursor = (await GeoUnit.findById(cursor.parentId))!;
      inside = bengaluruIds.has(cursor.id as string);
    }
    if (inside) eligible.push(user);
  }

  const severityChoices = [5, 4, 4, 5, 3, 4, 5, 4, 4];
  let cast = 0;
  for (const voter of eligible) {
    const choice = severityChoices[cast % severityChoices.length]!;
    await castVote(cityPoll.id as string, voter.id as string, choice, {
      ipHash: sha256(`seed-${voter.id}`),
      deviceFingerprintHash: null,
    }).catch(() => undefined);
    cast += 1;
  }

  await Poll.updateOne({ _id: cityPoll._id }, { endsAt: new Date(Date.now() - 1000) });
  await sweepPolls();

  const closed = await Poll.findById(cityPoll._id);
  logger.info(
    {
      cityPoll: { votes: closed?.resultsSnapshot?.totalVotes, quorumMet: closed?.resultsSnapshot?.quorumMet },
      cityIssueStatus: (await Issue.findById(cityIssue._id))?.status,
    },
    'seed: polls ready (open national + open ward + closed city)',
  );
}

/** §12: demo discussion + follows so /me, feeds, and trending are demoable. */
export async function seedDemoEngagement(): Promise<void> {
  if (await Comment.exists({})) {
    logger.info('seed: engagement already present, skipping');
    return;
  }
  const wardIssue = await Issue.findOne({ slug: /^broken-footpath-slabs/ });
  const nationalIssue = await Issue.findOne({ slug: /^review-e20-ethanol/ });
  if (!wardIssue || !nationalIssue) return;
  const demo = await User.find({ handle: /^DemoCitizen_/ }).sort({ handle: 1 }).limit(12);

  const wardComments: Array<[number, string, 'support' | 'oppose' | 'neutral']> = [
    [3, 'Walked this stretch today — two more slabs have caved since last month.', 'support'],
    [4, 'My mother tripped here in June. It needs a full rebuild, not patchwork.', 'support'],
    [5, 'The drainage under the slabs is the real problem; fixing slabs alone will not last.', 'neutral'],
  ];
  for (const [idx, body, stance] of wardComments) {
    const user = demo[idx];
    if (!user) continue;
    const comment = await createComment(wardIssue.id as string, user.id as string, { body, stance });
    if (idx === 3) {
      const replier = demo[6];
      if (replier) {
        await createComment(wardIssue.id as string, replier.id as string, {
          body: 'Agreed — BBMP patched it in 2024 and it failed within a monsoon.',
          parentId: comment.id as string,
        });
      }
    }
  }
  await createComment(nationalIssue.id as string, demo[7]!.id as string, {
    body: 'My 2019 hatchback drops 3-4 km/l on E20. Compatibility data should be public.',
    stance: 'support',
  });
  await createComment(nationalIssue.id as string, demo[8]!.id as string, {
    body: 'Blending cuts oil imports though — the review should weigh that too.',
    stance: 'oppose',
  });

  for (const user of demo.slice(0, 8)) {
    await followIssue(user.id as string, wardIssue.id as string);
  }
  for (const user of demo.slice(4, 10)) {
    await followIssue(user.id as string, nationalIssue.id as string);
  }

  await recomputeTrending();
  logger.info('seed: engagement ready (comments + stances, follows, trending buckets)');
}

/**
 * Existing-DB role fixup (runs even when the main demo seed skips):
 * DemoCitizen_1002 = admin, DemoCitizen_1003 = moderator.
 */
export async function seedDemoRoles(): Promise<void> {
  await User.updateOne({ handle: 'DemoCitizen_1002' }, { $addToSet: { roles: 'admin' } });
  await User.updateOne({ handle: 'DemoCitizen_1003' }, { $addToSet: { roles: 'moderator' } });
}

/** Listeners must be live so seeding writes real timelines. */
export function prepareSeedRuntime(): void {
  registerTimelineListeners();
  registerIssueListeners();
  registerPollListeners();
  registerNotificationListeners();
}
