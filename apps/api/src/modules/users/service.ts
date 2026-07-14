import { randomBytes } from 'node:crypto';
import { Types } from 'mongoose';
import {
  CREDIBILITY_BANDS,
  HANDLE_RENAME_COOLDOWN_DAYS,
  LOCATION_CHANGE_COOLDOWN_DAYS,
  PHONE_PURGE_RETENTION_DAYS,
  type CredibilityLevel,
  type EmailDigestPref,
  type L2Method,
} from '@fifth-pillar/shared';
import { getSetting, SETTING_KEYS } from '../../lib/settings.js';
import { AppError } from '../../middleware/error.js';
import { eventBus } from '../../lib/event-bus.js';
import { getUnit, resolvePoint } from '../geo/service.js';
import { generateHandle } from './handle.js';
import { User, type UserDoc } from './model.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// ── Serializers (§8: these two shapes are the ONLY user representations the
// API may emit; neither carries phone fields) ────────────────────────────────

/** Own profile — everything the account holder may see about themself. */
export function toMe(user: UserDoc, locationName?: string | null) {
  return {
    id: user.id as string,
    handle: user.handle,
    avatarSeed: user.avatarSeed,
    email: user.email ?? null,
    emailVerified: Boolean(user.emailVerifiedAt),
    verificationTier: user.verificationTier,
    roles: user.roles,
    credibilityLevel: user.credibilityLevel,
    location: user.location
      ? {
          geoUnitId: user.location.geoUnitId.toString(),
          level: user.location.level,
          name: locationName ?? null,
          changedAt: user.location.changedAt,
        }
      : null,
    prefs: user.prefs,
    createdAt: user.createdAt,
  };
}

/** §8.4 public profile: handle, avatar, credibility level, coarse location name, counts. Nothing else, ever. */
export function toPublicProfile(user: UserDoc, locationName?: string | null) {
  return {
    handle: user.deletedAt ? `deleted_user_${(user.id as string).slice(-4)}` : user.handle,
    avatarSeed: user.avatarSeed,
    credibilityLevel: user.credibilityLevel,
    verificationTier: user.verificationTier === 'L2' ? 'L2' : undefined,
    locationName: locationName ?? null,
    // Contribution counters are denormalized from the issues module in M2.
    contributions: { issues: 0, confirmations: 0, comments: 0 },
    joinedAt: user.createdAt,
  };
}

// ── Account lifecycle (called by the auth module — service API, not models) ─

export async function findByPhoneHash(phoneHash: string): Promise<UserDoc | null> {
  return User.findOne({ phoneHash, deletedAt: null });
}

export async function findById(id: string): Promise<UserDoc> {
  const user = Types.ObjectId.isValid(id) ? await User.findById(id) : null;
  if (!user || user.deletedAt) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  return user;
}

export async function createL1User(input: {
  phoneHash: string;
  phoneEncrypted: string;
  phoneCountry: string;
}): Promise<UserDoc> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const user = await User.create({
        handle: generateHandle(),
        avatarSeed: randomBytes(8).toString('hex'),
        phoneHash: input.phoneHash,
        phoneEncrypted: input.phoneEncrypted,
        phoneCountry: input.phoneCountry,
        verificationTier: 'L1',
      });
      eventBus.emit('user.registered', { userId: user.id as string, phoneCountry: user.phoneCountry });
      return user;
    } catch (err) {
      // Retry only on handle collision; a duplicate phoneHash is a real conflict.
      const dup = err as { code?: number; keyPattern?: Record<string, unknown> };
      if (dup.code === 11000 && dup.keyPattern?.handle) continue;
      throw err;
    }
  }
  throw new AppError(500, 'HANDLE_GENERATION_FAILED', 'Could not allocate a unique handle');
}

// ── Profile updates ──────────────────────────────────────────────────────────

export async function updateMe(
  userId: string,
  patch: {
    handle?: string;
    prefs?: Partial<{
      emailDigest: EmailDigestPref;
      pushEnabled: boolean;
      notifyOnFollowedIssue: boolean;
      notifyPollDeadlines: boolean;
    }>;
  },
): Promise<UserDoc> {
  const user = await findById(userId);

  if (patch.handle && patch.handle !== user.handle) {
    const cutoff = Date.now() - HANDLE_RENAME_COOLDOWN_DAYS * DAY_MS;
    if (user.handleChangedAt && user.handleChangedAt.getTime() > cutoff) {
      throw new AppError(
        429,
        'RENAME_COOLDOWN',
        `Pseudonym can be changed once every ${HANDLE_RENAME_COOLDOWN_DAYS} days`,
      );
    }
    const taken = await User.findOne({ handle: patch.handle });
    if (taken) throw new AppError(409, 'HANDLE_TAKEN', 'That pseudonym is already in use');
    user.handle = patch.handle;
    user.handleChangedAt = new Date();
  }

  if (patch.prefs) Object.assign(user.prefs, patch.prefs);
  await user.save();
  return user;
}

export async function getPublicByHandle(handle: string) {
  const user = await User.findOne({ handle, deletedAt: null });
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  const locationName = user.location ? (await getUnit(user.location.geoUnitId.toString())).name : null;
  return toPublicProfile(user, locationName);
}

/** Contribution counts for the public profile (computed by the routes layer). */
export function withContributions(
  profile: ReturnType<typeof toPublicProfile>,
  counts: { issues: number; confirmations: number; comments: number },
) {
  return { ...profile, contributions: counts };
}

// ── Declared location (§3 Decision 8 — always optional) ─────────────────────

function assertLocationCooldown(user: UserDoc): void {
  const cutoff = Date.now() - LOCATION_CHANGE_COOLDOWN_DAYS * DAY_MS;
  if (user.lastLocationChangeAt && user.lastLocationChangeAt.getTime() > cutoff) {
    const nextAt = new Date(user.lastLocationChangeAt.getTime() + LOCATION_CHANGE_COOLDOWN_DAYS * DAY_MS);
    throw new AppError(429, 'LOCATION_COOLDOWN', `Location can change once every ${LOCATION_CHANGE_COOLDOWN_DAYS} days (next change ${nextAt.toISOString().slice(0, 10)})`);
  }
}

/** Set/change declared location via manual geo-unit pick or lat/lng resolve. */
export async function setLocation(
  userId: string,
  input: { geoUnitId?: string; lat?: number; lng?: number },
): Promise<UserDoc> {
  const user = await findById(userId);
  assertLocationCooldown(user);

  let unitId: string;
  let level: string;
  if (input.geoUnitId) {
    const unit = await getUnit(input.geoUnitId);
    if (unit.level === 'country') {
      throw new AppError(400, 'INVALID_LOCATION_LEVEL', 'Declared location must be a state, city, zone, or ward — national participation needs no location');
    }
    unitId = unit.id as string;
    level = unit.level;
  } else if (input.lat !== undefined && input.lng !== undefined) {
    const chain = await resolvePoint(input.lat, input.lng);
    const ward = chain[0]!;
    unitId = ward.id as string;
    level = ward.level;
  } else {
    throw new AppError(400, 'VALIDATION_ERROR', 'Provide geoUnitId or lat/lng');
  }

  const now = new Date();
  user.location = {
    geoUnitId: new Types.ObjectId(unitId),
    level: level as Exclude<UserDoc['location'], null>['level'],
    changedAt: now,
  };
  user.lastLocationChangeAt = now;
  await user.save();
  eventBus.emit('user.location_changed', { userId: user.id as string, geoUnitId: unitId, level });
  return user;
}

export async function unsetLocation(userId: string): Promise<UserDoc> {
  const user = await findById(userId);
  if (user.location) {
    user.location = null;
    user.lastLocationChangeAt = new Date();
    await user.save();
    eventBus.emit('user.location_changed', { userId: user.id as string, geoUnitId: null, level: null });
  }
  return user;
}

// ── Credibility (§7.5) ───────────────────────────────────────────────────────

function levelFor(score: number): CredibilityLevel {
  if (score >= CREDIBILITY_BANDS.veteran.min) return 'veteran';
  if (score >= CREDIBILITY_BANDS.trusted.min) return 'trusted';
  return 'new';
}

/** Adjust the internal score and recompute the public level. */
export async function adjustCredibility(userId: string, delta: number): Promise<void> {
  if (!Types.ObjectId.isValid(userId)) return;
  const user = await User.findById(userId);
  if (!user || user.deletedAt) return;
  user.credibilityScore = Math.max(0, user.credibilityScore + delta);
  user.credibilityLevel = levelFor(user.credibilityScore);
  await user.save();
}

// ── L2 verification (§5.1 l2Verification, §6 /users/me/l2) ──────────────────

export async function submitL2(
  userId: string,
  input: { method: L2Method; geoUnitId: string; evidenceMediaIds: string[] },
): Promise<UserDoc> {
  const user = await findById(userId);
  if (user.verificationTier === 'L2') throw new AppError(409, 'ALREADY_L2', 'You are already residency-verified');
  if (user.l2Verification?.status === 'pending') {
    throw new AppError(409, 'L2_PENDING', 'Your previous submission is still under review');
  }
  const unit = await getUnit(input.geoUnitId);
  if (unit.level === 'country') {
    throw new AppError(400, 'INVALID_LOCATION_LEVEL', 'Residency verification targets a state, city, zone, or ward');
  }
  user.l2Verification = {
    method: input.method,
    status: 'pending',
    geoUnitId: new Types.ObjectId(input.geoUnitId),
    reviewedBy: null,
    reviewedAt: null,
    evidenceMediaIds: input.evidenceMediaIds.map((id) => new Types.ObjectId(id)),
  };
  await user.save();
  return user;
}

export async function listL2Queue(): Promise<UserDoc[]> {
  return User.find({ deletedAt: null, 'l2Verification.status': 'pending' }).sort({ updatedAt: 1 }).limit(100);
}

/** Moderator review (§6 /mod/l2). Approve ⇒ tier L2, scoped to the unit. */
export async function reviewL2(targetUserId: string, reviewerId: string, approve: boolean): Promise<UserDoc> {
  const user = await findById(targetUserId);
  if (user.l2Verification?.status !== 'pending') {
    throw new AppError(409, 'NO_PENDING_L2', 'No pending L2 submission for this user');
  }
  user.l2Verification.status = approve ? 'approved' : 'rejected';
  user.l2Verification.reviewedBy = new Types.ObjectId(reviewerId);
  user.l2Verification.reviewedAt = new Date();
  if (approve) user.verificationTier = 'L2';
  await user.save();
  return user;
}

// ── Account deletion (§8.8) ──────────────────────────────────────────────────

/**
 * Soft delete: public surfaces mask the handle, votes stay as anonymous
 * counts, phoneHash is released so the number can register again, and the
 * encrypted phone is purged by the daily privacy job after the retention
 * window.
 */
export async function deleteAccount(userId: string): Promise<void> {
  const user = await findById(userId);
  user.deletedAt = new Date();
  user.phoneHash = `deleted:${randomBytes(16).toString('hex')}`;
  user.email = undefined;
  user.emailVerifiedAt = null;
  user.location = null;
  await user.save();
}

/** Daily privacy job: purge phoneEncrypted past the retention window (§8.8). */
export async function purgeDeletedPhones(): Promise<number> {
  const retentionDays = await getSetting(SETTING_KEYS.phonePurgeRetentionDays, PHONE_PURGE_RETENTION_DAYS);
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
  const res = await User.updateMany(
    { deletedAt: { $ne: null, $lt: cutoff }, phoneEncrypted: { $ne: '' } },
    { phoneEncrypted: '' },
  );
  return res.modifiedCount;
}

/** Admin user search (§6): handle only; NEVER phone/email (§8.2). */
export async function adminSearchUsers(q: string | undefined, limit: number) {
  const filter: Record<string, unknown> = { deletedAt: null };
  if (q) filter.handle = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  const users = await User.find(filter).sort({ createdAt: -1 }).limit(limit);
  return users.map((u) => ({
    id: u.id as string,
    handle: u.handle,
    roles: u.roles,
    status: u.status,
    verificationTier: u.verificationTier,
    credibilityLevel: u.credibilityLevel,
    createdAt: u.createdAt,
    lastActiveAt: u.lastActiveAt,
  }));
}

/** Batch mini-profiles for comment/feed authorship (§8.4-safe fields only). */
export async function publicMiniByIds(
  ids: string[],
): Promise<Map<string, { handle: string; avatarSeed: string; credibilityLevel: string }>> {
  const unique = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id));
  const users = await User.find({ _id: { $in: unique.map((id) => new Types.ObjectId(id)) } });
  return new Map(
    users.map((u) => [
      u.id as string,
      {
        handle: u.deletedAt ? `deleted_user_${(u.id as string).slice(-4)}` : u.handle,
        avatarSeed: u.avatarSeed,
        credibilityLevel: u.credibilityLevel,
      },
    ]),
  );
}

/**
 * Eligible-voter ids for reminder fan-out (§7.7): all active L1+ users for
 * national polls, or users declared within the given units for location polls.
 */
export async function eligibleVoterIds(locationUnitIds?: string[]): Promise<string[]> {
  const filter: Record<string, unknown> = {
    deletedAt: null,
    status: 'active',
    verificationTier: { $in: ['L1', 'L2'] },
  };
  if (locationUnitIds) {
    filter['location.geoUnitId'] = { $in: locationUnitIds.map((id) => new Types.ObjectId(id)) };
  }
  const docs = await User.find(filter).select('_id').limit(100_000);
  return docs.map((d) => d.id as string);
}

/** Digest recipients (§7.7): verified email + matching pref. */
export async function digestRecipients(
  pref: 'daily' | 'weekly',
): Promise<Array<{ id: string; email: string; locationGeoUnitId: string | null }>> {
  const docs = await User.find({
    deletedAt: null,
    status: 'active',
    'prefs.emailDigest': pref,
    email: { $exists: true },
    emailVerifiedAt: { $ne: null },
  }).limit(50_000);
  return docs.map((d) => ({
    id: d.id as string,
    email: d.email!,
    locationGeoUnitId: d.location ? d.location.geoUnitId.toString() : null,
  }));
}

export async function signupsSince(since: Date): Promise<number> {
  return User.countDocuments({ createdAt: { $gte: since } });
}

/**
 * §10 admin analytics: DAU/WAU/MAU from lastActiveAt, plus approximate
 * retention (share of users older than N days who were ever active after
 * their Nth day — an approximation, since only the latest activity is kept).
 */
export async function activityStats() {
  const now = Date.now();
  const day = 24 * 3_600_000;
  const active = (since: number) =>
    User.countDocuments({ deletedAt: null, lastActiveAt: { $gte: new Date(now - since) } });

  const retention = async (n: number) => {
    const eligible = await User.countDocuments({ deletedAt: null, createdAt: { $lt: new Date(now - n * day) } });
    if (eligible === 0) return null;
    const returned = await User.countDocuments({
      deletedAt: null,
      createdAt: { $lt: new Date(now - n * day) },
      $expr: { $gte: ['$lastActiveAt', { $add: ['$createdAt', n * day] }] },
    });
    return Number((returned / eligible).toFixed(3));
  };

  return {
    dau: await active(day),
    wau: await active(7 * day),
    mau: await active(30 * day),
    retentionApprox: { d1: await retention(1), d7: await retention(7), d30: await retention(30) },
  };
}

/** Verified citizens (L1+, active) — landing counter. */
export async function countCitizens(): Promise<number> {
  return User.countDocuments({ deletedAt: null, status: 'active', verificationTier: { $in: ['L1', 'L2'] } });
}

/** Fire-and-forget activity mark, throttled to one write per 15 minutes. */
export function touchLastActive(userId: string): void {
  const cutoff = new Date(Date.now() - 15 * 60 * 1000);
  void User.updateOne(
    { _id: userId, $or: [{ lastActiveAt: null }, { lastActiveAt: { $lt: cutoff } }] },
    { lastActiveAt: new Date() },
  ).catch(() => undefined);
}

/** Per-declared-unit user counts — consumed by the geo stats job (§5.4). */
export async function locationStats(): Promise<
  Array<{ geoUnitId: string; registered: number; l2: number; active30d: number }>
> {
  const activeCutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const rows = await User.aggregate<{
    _id: Types.ObjectId;
    registered: number;
    l2: number;
    active30d: number;
  }>([
    { $match: { deletedAt: null, status: 'active', 'location.geoUnitId': { $ne: null } } },
    {
      $group: {
        _id: '$location.geoUnitId',
        registered: { $sum: 1 },
        l2: { $sum: { $cond: [{ $eq: ['$verificationTier', 'L2'] }, 1, 0] } },
        active30d: { $sum: { $cond: [{ $gte: ['$lastActiveAt', activeCutoff] }, 1, 0] } },
      },
    },
  ]);
  return rows.map((r) => ({
    geoUnitId: r._id.toString(),
    registered: r.registered,
    l2: r.l2,
    active30d: r.active30d,
  }));
}

export async function locationNameOf(user: UserDoc): Promise<string | null> {
  if (!user.location) return null;
  try {
    return (await getUnit(user.location.geoUnitId.toString())).name;
  } catch {
    return null;
  }
}
