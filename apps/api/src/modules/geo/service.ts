import { Types } from 'mongoose';
import type { GeoLevel } from '@fifth-pillar/shared';
import { AppError } from '../../middleware/error.js';
import { GeoUnit, type GeoUnitDoc } from './model.js';

export interface GeoUnitPublic {
  id: string;
  level: GeoLevel;
  name: string;
  code: string;
  parentId: string | null;
  centroid: { type: 'Point'; coordinates: [number, number] } | null;
  stats: { registeredUsers: number; l2Users: number; activeUsers30d: number };
}

export function toPublicUnit(doc: GeoUnitDoc): GeoUnitPublic {
  return {
    id: doc.id as string,
    level: doc.level,
    name: doc.name,
    code: doc.code,
    parentId: doc.parentId ? doc.parentId.toString() : null,
    centroid: doc.centroid?.coordinates ? doc.centroid : null,
    stats: doc.stats,
  };
}

export async function listUnits(filter: { level?: GeoLevel; parentId?: string }): Promise<GeoUnitPublic[]> {
  const query: Record<string, unknown> = {};
  if (filter.level) query.level = filter.level;
  if (filter.parentId) query.parentId = new Types.ObjectId(filter.parentId);
  const docs = await GeoUnit.find(query).sort({ name: 1 }).limit(500);
  return docs.map(toPublicUnit);
}

export async function getUnit(id: string): Promise<GeoUnitDoc> {
  const doc = Types.ObjectId.isValid(id) ? await GeoUnit.findById(id) : null;
  if (!doc) throw new AppError(404, 'GEO_UNIT_NOT_FOUND', 'Geographic unit not found');
  return doc;
}

/** Walks parentId links from a unit up to the country root. */
export async function ancestryOf(unit: GeoUnitDoc): Promise<GeoUnitDoc[]> {
  const chain: GeoUnitDoc[] = [unit];
  let current = unit;
  while (current.parentId) {
    const parent = await GeoUnit.findById(current.parentId);
    if (!parent) break;
    chain.push(parent);
    current = parent;
  }
  return chain;
}

/**
 * §6 GET /geo/resolve — point-in-polygon at ward level, returning the full
 * ancestry chain (ward → zone → city → state → country).
 */
export async function resolvePoint(lat: number, lng: number): Promise<GeoUnitDoc[]> {
  const ward = await GeoUnit.findOne({
    level: 'ward',
    boundary: { $geoIntersects: { $geometry: { type: 'Point', coordinates: [lng, lat] } } },
  });
  if (!ward) {
    throw new AppError(404, 'NO_WARD_MATCH', 'No ward boundary covers this point (hierarchy may not be seeded for this region yet)');
  }
  return ancestryOf(ward);
}

/** Ancestor at a given level for a unit (e.g. the state containing a ward). */
export async function ancestorAtLevel(unitId: string, level: GeoLevel): Promise<GeoUnitDoc | null> {
  const unit = await getUnit(unitId);
  const chain = await ancestryOf(unit);
  return chain.find((u) => u.level === level) ?? null;
}

/** Whether a [lng, lat] point falls inside a unit's boundary (null = no boundary data). */
export async function unitContainsPoint(unitId: string, lngLat: [number, number]): Promise<boolean | null> {
  const unit = await getUnit(unitId);
  if (!unit.boundary?.coordinates) return null;
  const hit = await GeoUnit.findOne({
    _id: unit._id,
    boundary: { $geoIntersects: { $geometry: { type: 'Point', coordinates: lngLat } } },
  });
  return hit !== null;
}

/** Centroid of a unit, if known ([lng, lat]). */
export async function unitCentroid(unitId: string): Promise<[number, number] | null> {
  const unit = await getUnit(unitId);
  return unit.centroid?.coordinates ?? null;
}

/** §10 admin analytics: registered users per state (from the stats job). */
export async function signupsPerState(): Promise<Array<{ name: string; code: string; registeredUsers: number }>> {
  const states = await GeoUnit.find({ level: 'state', 'stats.registeredUsers': { $gt: 0 } }).sort({
    'stats.registeredUsers': -1,
  });
  return states.map((s) => ({ name: s.name, code: s.code, registeredUsers: s.stats.registeredUsers }));
}

/** Unit id + all descendant unit ids (for "declared anywhere inside X" queries). */
export async function descendantUnitIds(unitId: string): Promise<string[]> {
  const ids = [unitId];
  let frontier = [new Types.ObjectId(unitId)];
  while (frontier.length > 0) {
    const children = await GeoUnit.find({ parentId: { $in: frontier } }).select('_id');
    frontier = children.map((c) => c._id);
    ids.push(...children.map((c) => c.id as string));
  }
  return ids;
}

/** States/UTs with at least one registered user — landing counter. */
export async function countCoveredStates(): Promise<number> {
  return GeoUnit.countDocuments({ level: 'state', 'stats.registeredUsers': { $gt: 0 } });
}

/**
 * §5.4 stats recompute (nightly job; callable on demand). A user declared at
 * a unit counts toward that unit AND all its ancestors, so activeUsers30d is
 * a valid area-share denominator at any level (§7.3).
 */
export async function recomputeGeoStats(
  rows: Array<{ geoUnitId: string; registered: number; l2: number; active30d: number }>,
): Promise<void> {
  const totals = new Map<string, { registeredUsers: number; l2Users: number; activeUsers30d: number }>();
  const bump = (unitId: string, r: (typeof rows)[number]) => {
    const t = totals.get(unitId) ?? { registeredUsers: 0, l2Users: 0, activeUsers30d: 0 };
    t.registeredUsers += r.registered;
    t.l2Users += r.l2;
    t.activeUsers30d += r.active30d;
    totals.set(unitId, t);
  };

  const ancestryCache = new Map<string, string[]>();
  for (const row of rows) {
    let chainIds = ancestryCache.get(row.geoUnitId);
    if (!chainIds) {
      const unit = await GeoUnit.findById(row.geoUnitId);
      if (!unit) continue;
      chainIds = (await ancestryOf(unit)).map((u) => u.id as string);
      ancestryCache.set(row.geoUnitId, chainIds);
    }
    for (const id of chainIds) bump(id, row);
  }

  // Reset everything, then write the fresh aggregates.
  await GeoUnit.updateMany({}, { $set: { stats: { registeredUsers: 0, l2Users: 0, activeUsers30d: 0 } } });
  for (const [id, stats] of totals) {
    await GeoUnit.updateOne({ _id: id }, { $set: { stats } });
  }
}
