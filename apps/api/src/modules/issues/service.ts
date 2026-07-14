import { Types } from 'mongoose';
import {
  DEFAULT_CONFIRMATIONS_TO_VERIFY,
  DEFAULT_SCOPE_CREATION_RULES,
  CREDIBILITY_LEVELS,
  type IssueScope,
  type IssueStatus,
} from '@fifth-pillar/shared';
import { AppError } from '../../middleware/error.js';
import { eventBus } from '../../lib/event-bus.js';
import { getSetting, SETTING_KEYS } from '../../lib/settings.js';
import { getUnit, resolvePoint, toPublicUnit } from '../geo/service.js';
import { findById as findUserById } from '../users/service.js';
import type { UserDoc } from '../users/model.js';
import { attachMediaToIssue } from '../media/service.js';
import { Category, DuplicateCandidate, Issue, IssueConfirmation, type IssueDoc } from './model.js';
import { findDuplicates, type DuplicateHit } from './duplicates.js';
import { transitionIssue } from './state-machine.js';
import { trendingIssues } from './trending.js';

const CONFIRMATION_MILESTONES = [10, 25, 50, 100, 250, 1000];

// ── Serialization ────────────────────────────────────────────────────────────

export async function toPublicIssue(issue: IssueDoc) {
  const category = await Category.findById(issue.categoryId);
  const unit = issue.location ? await getUnit(issue.location.geoUnitId.toString()).catch(() => null) : null;
  // §7.2: merged issues carry the winner's slug so the web can 301.
  let mergedIntoSlug: string | null = null;
  if (issue.status === 'MERGED' && issue.mergedIntoIssueId) {
    const winner = await Issue.findById(issue.mergedIntoIssueId).select('slug');
    mergedIntoSlug = winner?.slug ?? null;
  }
  return {
    mergedIntoSlug,
    id: issue.id as string,
    title: issue.title,
    slug: issue.slug,
    description: issue.description,
    category: category ? { key: category.key, label: category.label, icon: category.icon } : null,
    scope: issue.scope,
    location: issue.location
      ? {
          geoUnit: unit ? toPublicUnit(unit) : null,
          point: issue.location.point?.coordinates ?? null,
        }
      : null,
    status: issue.status,
    severityScore: issue.severityScore,
    counters: issue.counters,
    accountableAuthority: issue.accountableAuthority,
    officialResponseAt: issue.officialResponseAt,
    firstReportedAt: issue.firstReportedAt,
    createdAt: issue.createdAt,
  };
}

async function toDuplicateSummary(hits: DuplicateHit[]) {
  return Promise.all(
    hits.map(async (h) => ({
      id: h.issue.id as string,
      title: h.issue.title,
      slug: h.issue.slug,
      scope: h.issue.scope,
      status: h.issue.status,
      confirmations: h.issue.counters.confirmations,
      score: Number(h.score.toFixed(3)),
      distanceMeters: h.distanceMeters,
    })),
  );
}

// ── Creation (§6 POST /issues, §3 Decision 10) ──────────────────────────────

function credibilityRank(level: string): number {
  return CREDIBILITY_LEVELS.indexOf(level as (typeof CREDIBILITY_LEVELS)[number]);
}

async function assertScopeGate(user: UserDoc, scope: IssueScope): Promise<void> {
  const isMod = user.roles.includes('moderator') || user.roles.includes('admin');
  if (isMod) return;
  const rules = await getSetting(SETTING_KEYS.scopeCreationRules, DEFAULT_SCOPE_CREATION_RULES);
  const required = rules[scope] ?? DEFAULT_SCOPE_CREATION_RULES[scope];
  if (credibilityRank(user.credibilityLevel) < credibilityRank(required)) {
    throw new AppError(
      403,
      'SCOPE_GATE',
      `Raising a ${scope} issue requires ${required} credibility (you are ${user.credibilityLevel}). This throttles duplicate high-visibility issues — build credibility with local reports first.`,
    );
  }
}

function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 80);
}

async function uniqueSlug(title: string): Promise<string> {
  const base = slugify(title) || 'issue';
  let slug = base;
  for (let i = 0; ; i++) {
    if (!(await Issue.exists({ slug }))) return slug;
    slug = `${base}-${Math.random().toString(36).slice(2, 6)}`;
    if (i > 5) return `${base}-${Date.now().toString(36)}`;
  }
}

export interface CreateIssueInput {
  title: string;
  description: string;
  categoryId: string;
  location?: { geoUnitId?: string; lat?: number; lng?: number };
  affectedGeoUnitIds?: string[];
  mediaIds?: string[];
  accountableAuthority?: string;
  force?: boolean;
}

export type CreateIssueResult =
  | { created: true; issue: IssueDoc }
  | { created: false; duplicates: Awaited<ReturnType<typeof toDuplicateSummary>> };

export async function createIssue(userId: string, input: CreateIssueInput): Promise<CreateIssueResult> {
  const user = await findUserById(userId);
  if (user.status !== 'active') throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Account is not active');

  const category = await Category.findById(input.categoryId);
  if (!category?.active) throw new AppError(400, 'CATEGORY_INVALID', 'Unknown category');

  // Derive scope from the OPTIONAL location (§5.5): national when untagged.
  let scope: IssueScope = 'national';
  let locationDoc: IssueDoc['location'] = null;
  let locationName: string | null = null;
  let point: [number, number] | null = null;

  if (input.location?.geoUnitId || (input.location?.lat !== undefined && input.location?.lng !== undefined)) {
    let unitId: string;
    if (input.location.geoUnitId) {
      const unit = await getUnit(input.location.geoUnitId);
      if (unit.level === 'country') {
        throw new AppError(400, 'INVALID_LOCATION_LEVEL', 'Tagging the whole country is just a national issue — omit location instead');
      }
      unitId = unit.id as string;
      scope = unit.level;
      locationName = unit.name;
    } else {
      const chain = await resolvePoint(input.location.lat!, input.location.lng!);
      unitId = chain[0]!.id as string;
      scope = chain[0]!.level as IssueScope;
      locationName = chain[0]!.name;
    }
    if (input.location.lat !== undefined && input.location.lng !== undefined) {
      point = [input.location.lng, input.location.lat];
    }
    locationDoc = {
      geoUnitId: new Types.ObjectId(unitId),
      point: point ? { type: 'Point', coordinates: point } : null,
    };
  }

  await assertScopeGate(user, scope);

  // §7.2: duplicate detection always runs; force=true creates anyway but
  // leaves a duplicate_candidates row for moderator review.
  const duplicates = await findDuplicates({ title: input.title, categoryId: input.categoryId, point });
  if (duplicates.length > 0 && !input.force) {
    return { created: false, duplicates: await toDuplicateSummary(duplicates) };
  }

  const now = new Date();
  const issue = await Issue.create({
    title: input.title,
    slug: await uniqueSlug(input.title),
    description: input.description,
    categoryId: category._id,
    scope,
    location: locationDoc,
    affectedGeoUnitIds: (input.affectedGeoUnitIds ?? (locationDoc ? [locationDoc.geoUnitId.toString()] : [])).map(
      (id) => new Types.ObjectId(id),
    ),
    status: 'REPORTED',
    statusHistory: [{ from: null, to: 'REPORTED', actorId: user._id, reason: null, at: now }],
    createdBy: user._id,
    firstReportedAt: now,
    accountableAuthority: input.accountableAuthority ?? null,
  });

  if (duplicates.length > 0) {
    await DuplicateCandidate.insertMany(
      duplicates.map((d) => ({
        issueId: issue._id,
        candidateIssueId: d.issue._id,
        score: d.score,
        signals: { distanceMeters: d.distanceMeters, textSim: d.textSim },
      })),
    );
  }

  await eventBus.emit('issue.reported', {
    issueId: issue.id as string,
    actorId: userId,
    title: issue.title,
    scope,
    categoryKey: category.key,
    locationName,
  });

  // After ISSUE_REPORTED so EVIDENCE_ADDED events sequence behind it.
  if (input.mediaIds?.length) {
    await attachMediaToIssue(input.mediaIds, issue.id as string, userId);
  }

  return { created: true, issue };
}

// ── Read paths ───────────────────────────────────────────────────────────────

export async function getIssueBySlug(slug: string): Promise<IssueDoc> {
  const issue = await Issue.findOne({ slug, deletedAt: null });
  if (!issue) throw new AppError(404, 'ISSUE_NOT_FOUND', 'Issue not found');
  return issue;
}

export async function getIssueById(id: string): Promise<IssueDoc> {
  const issue = Types.ObjectId.isValid(id) ? await Issue.findById(id) : null;
  if (!issue || issue.deletedAt) throw new AppError(404, 'ISSUE_NOT_FOUND', 'Issue not found');
  return issue;
}

export interface ListIssuesQuery {
  scope?: IssueScope;
  geoUnitId?: string;
  category?: string;
  status?: IssueStatus;
  sort: 'trending' | 'new' | 'most_supported';
  bbox?: [number, number, number, number];
  cursor?: string;
  limit: number;
}

export async function listIssues(query: ListIssuesQuery) {
  const filter: Record<string, unknown> = { deletedAt: null };
  if (query.scope) filter.scope = query.scope;
  if (query.status) filter.status = query.status;
  if (query.category) {
    const category = await Category.findOne({ key: query.category });
    filter.categoryId = category?._id ?? new Types.ObjectId('000000000000000000000000');
  }
  if (query.geoUnitId) {
    filter.$or = [
      { 'location.geoUnitId': new Types.ObjectId(query.geoUnitId) },
      { affectedGeoUnitIds: new Types.ObjectId(query.geoUnitId) },
    ];
  }
  if (query.bbox) {
    // Map view returns only located issues (§6).
    const [w, s, e, n] = query.bbox;
    filter['location.point'] = { $geoWithin: { $box: [[w, s], [e, n]] } };
  }

  // §7.8: sort=trending reads the Redis bucket implied by the active filter
  // (geoUnitId → that unit's bucket; otherwise national). Falls back to
  // most_supported when the bucket is cold.
  if (query.sort === 'trending' && !query.bbox) {
    const bucket = query.geoUnitId ? `geo:${query.geoUnitId}` : 'national';
    const ids = await trendingIssues(bucket, query.limit);
    if (ids.length > 0) {
      const docs = await Issue.find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) }, ...filter });
      const order = new Map(ids.map((id, i) => [id, i]));
      docs.sort((a, b) => (order.get(a.id as string) ?? 99) - (order.get(b.id as string) ?? 99));
      return { issues: await Promise.all(docs.map(toPublicIssue)), nextCursor: null };
    }
  }

  const bySupport = query.sort === 'most_supported' || query.sort === 'trending';
  if (query.cursor) {
    const decoded = JSON.parse(Buffer.from(query.cursor, 'base64url').toString()) as {
      c?: number;
      id: string;
    };
    if (bySupport && decoded.c !== undefined) {
      filter.$and = [
        ...(filter.$and as unknown[] ?? []),
        {
          $or: [
            { 'counters.confirmations': { $lt: decoded.c } },
            { 'counters.confirmations': decoded.c, _id: { $lt: new Types.ObjectId(decoded.id) } },
          ],
        },
      ];
    } else {
      filter._id = { $lt: new Types.ObjectId(decoded.id) };
    }
  }

  const docs = await Issue.find(filter)
    .sort(bySupport ? { 'counters.confirmations': -1, _id: -1 } : { _id: -1 })
    .limit(query.limit + 1);

  const page = docs.slice(0, query.limit);
  const last = page.at(-1);
  return {
    issues: await Promise.all(page.map(toPublicIssue)),
    nextCursor:
      docs.length > query.limit && last
        ? Buffer.from(
            JSON.stringify(bySupport ? { c: last.counters.confirmations, id: last.id } : { id: last.id }),
          ).toString('base64url')
        : null,
  };
}

// ── Edit (§6: author within 24h, else moderator) ────────────────────────────

export async function updateIssue(
  issueId: string,
  userId: string,
  patch: { title?: string; description?: string; categoryId?: string; accountableAuthority?: string },
): Promise<IssueDoc> {
  const issue = await getIssueById(issueId);
  const user = await findUserById(userId);
  const isMod = user.roles.includes('moderator') || user.roles.includes('admin');
  const isAuthor = issue.createdBy.toString() === userId;
  const within24h = Date.now() - issue.createdAt.getTime() < 24 * 60 * 60 * 1000;
  if (!isMod && !(isAuthor && within24h)) {
    throw new AppError(403, 'EDIT_FORBIDDEN', 'Issues can be edited by their author within 24 hours, after that by moderators');
  }
  if (patch.categoryId) {
    const category = await Category.findById(patch.categoryId);
    if (!category?.active) throw new AppError(400, 'CATEGORY_INVALID', 'Unknown category');
    issue.categoryId = category._id;
  }
  if (patch.title) issue.title = patch.title;
  if (patch.description) issue.description = patch.description;
  if (patch.accountableAuthority !== undefined) issue.accountableAuthority = patch.accountableAuthority;
  await issue.save();
  return issue;
}

// ── Confirmations (§5.6, §7.1 automation) ────────────────────────────────────

export async function confirmIssue(
  issueId: string,
  userId: string,
  input: { note?: string; mediaIds?: string[] },
): Promise<{ confirmations: number; issueStatus: IssueStatus }> {
  const issue = await getIssueById(issueId);
  if (!['REPORTED', 'COMMUNITY_VERIFIED', 'CONSENSUS_BUILDING'].includes(issue.status)) {
    throw new AppError(409, 'ISSUE_NOT_CONFIRMABLE', `Issue is ${issue.status}`);
  }
  if (issue.createdBy.toString() === userId) {
    throw new AppError(409, 'SELF_CONFIRM', 'Reporting the issue already counts as your confirmation');
  }

  try {
    await IssueConfirmation.create({
      issueId: issue._id,
      userId: new Types.ObjectId(userId),
      note: input.note ?? null,
      mediaIds: (input.mediaIds ?? []).map((id) => new Types.ObjectId(id)),
    });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) {
      throw new AppError(409, 'ALREADY_CONFIRMED', 'You have already confirmed this issue');
    }
    throw err;
  }

  if (input.mediaIds?.length) {
    await attachMediaToIssue(input.mediaIds, issue.id as string, userId);
  }

  const updated = await Issue.findByIdAndUpdate(
    issue._id,
    { $inc: { 'counters.confirmations': 1 } },
    { new: true },
  );
  const count = updated!.counters.confirmations;

  if (CONFIRMATION_MILESTONES.includes(count)) {
    await eventBus.emit('issue.confirmation_milestone', { issueId: issue.id as string, count });
  }

  // §7.1: REPORTED → COMMUNITY_VERIFIED at N distinct L1+ confirmations (admin-tunable).
  const verifyAt = await getSetting(SETTING_KEYS.confirmationsToVerify, DEFAULT_CONFIRMATIONS_TO_VERIFY);
  if (updated!.status === 'REPORTED' && count >= verifyAt) {
    await transitionIssue(updated!, 'COMMUNITY_VERIFIED', { type: 'system', id: null }, `${count} citizens confirmed this issue`);
  }

  return { confirmations: count, issueStatus: updated!.status };
}

/**
 * Poll-close outcome hook (called by the polls module — §7.3). Updates the
 * denormalized participation counters + severity score and drives the
 * CONSENSUS_BUILDING → MANDATED transition when quorum + severity floor hold.
 */
export async function applyPollOutcome(
  issueId: string,
  outcome: {
    totalVotes: number;
    verifiedVotes: number;
    distinctRegions: number;
    severityScore: number | null;
    mandate: boolean;
    mandateReason: string | null;
  },
): Promise<void> {
  const issue = await getIssueById(issueId);
  issue.counters.totalVotes = outcome.totalVotes;
  issue.counters.verifiedVotes = outcome.verifiedVotes;
  issue.counters.distinctRegions = outcome.distinctRegions;
  if (outcome.severityScore !== null) issue.severityScore = outcome.severityScore;
  await issue.save();

  if (outcome.mandate && issue.status === 'CONSENSUS_BUILDING') {
    await transitionIssue(issue, 'MANDATED', { type: 'system', id: null }, outcome.mandateReason);
  }
}

// ── Merge support (§7.2 — called by the moderation module) ──────────────────

export async function confirmerIds(issueId: string): Promise<string[]> {
  const docs = await IssueConfirmation.find({ issueId: new Types.ObjectId(issueId) }).select('userId');
  return docs.map((d) => d.userId.toString());
}

/** Re-point confirmations from the losing to the winning issue (dedup-safe). */
export async function repointConfirmations(fromIssueId: string, intoIssueId: string): Promise<void> {
  const docs = await IssueConfirmation.find({ issueId: new Types.ObjectId(fromIssueId) });
  for (const doc of docs) {
    doc.issueId = new Types.ObjectId(intoIssueId);
    await doc.save().catch(async (err: { code?: number }) => {
      if (err.code === 11000) await IssueConfirmation.deleteOne({ _id: doc._id }); // already confirmed the winner
      else throw err;
    });
  }
}

/** Recount denormalized engagement counters after a merge. */
export async function recountEngagement(issueId: string, counts: { followers: number; evidence: number }): Promise<void> {
  const confirmations = await IssueConfirmation.countDocuments({ issueId: new Types.ObjectId(issueId) });
  await Issue.updateOne(
    { _id: issueId },
    {
      'counters.confirmations': confirmations,
      'counters.followers': counts.followers,
      'counters.evidenceCount': counts.evidence,
    },
  );
}

export async function countIssuesByAuthor(userId: string): Promise<number> {
  return Issue.countDocuments({ createdBy: new Types.ObjectId(userId), deletedAt: null });
}

export async function countConfirmationsByUser(userId: string): Promise<number> {
  return IssueConfirmation.countDocuments({ userId: new Types.ObjectId(userId) });
}

/** Issues the escalation scanner considers (§7.7). */
export async function issuesForEscalationScan(): Promise<IssueDoc[]> {
  return Issue.find({
    deletedAt: null,
    status: { $in: ['COMMUNITY_VERIFIED', 'CONSENSUS_BUILDING', 'MANDATED'] },
  }).limit(5000);
}

/** §10 admin analytics: issues per scope and per status. */
export async function issuesBreakdown() {
  const rows = await Issue.aggregate<{ _id: { scope: string; status: string }; n: number }>([
    { $match: { deletedAt: null } },
    { $group: { _id: { scope: '$scope', status: '$status' }, n: { $sum: 1 } } },
  ]);
  const byScope: Record<string, number> = {};
  const byStatus: Record<string, number> = {};
  for (const row of rows) {
    byScope[row._id.scope] = (byScope[row._id.scope] ?? 0) + row.n;
    byStatus[row._id.status] = (byStatus[row._id.status] ?? 0) + row.n;
  }
  return { byScope, byStatus };
}

export async function countIssuesByStatus(): Promise<{ total: number; mandated: number }> {
  const [total, mandated] = await Promise.all([
    Issue.countDocuments({ deletedAt: null, status: { $nin: ['MERGED', 'REJECTED'] } }),
    Issue.countDocuments({ deletedAt: null, status: 'MANDATED' }),
  ]);
  return { total, mandated };
}

export async function listCategories() {
  const categories = await Category.find({ active: true }).sort({ label: 1 });
  return categories.map((c) => ({ id: c.id as string, key: c.key, label: c.label, icon: c.icon }));
}
