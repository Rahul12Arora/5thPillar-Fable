import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import type { Types } from 'mongoose';
import { GeoUnit } from '../modules/geo/model.js';
import { logger } from '../lib/logger.js';

const here = dirname(fileURLToPath(import.meta.url));
const WARDS_GEOJSON = join(here, '../../../../infra/seeds/geo/bbmp-wards.geojson');

/** All 28 states + 8 UTs (ISO 3166-2:IN). Karnataka is the Phase 1 beachhead;
 * the rest are stubs — the hierarchy extends to them without code changes. */
const STATES: Array<[string, string]> = [
  ['IN-AP', 'Andhra Pradesh'], ['IN-AR', 'Arunachal Pradesh'], ['IN-AS', 'Assam'],
  ['IN-BR', 'Bihar'], ['IN-CT', 'Chhattisgarh'], ['IN-GA', 'Goa'], ['IN-GJ', 'Gujarat'],
  ['IN-HR', 'Haryana'], ['IN-HP', 'Himachal Pradesh'], ['IN-JH', 'Jharkhand'],
  ['IN-KA', 'Karnataka'], ['IN-KL', 'Kerala'], ['IN-MP', 'Madhya Pradesh'],
  ['IN-MH', 'Maharashtra'], ['IN-MN', 'Manipur'], ['IN-ML', 'Meghalaya'],
  ['IN-MZ', 'Mizoram'], ['IN-NL', 'Nagaland'], ['IN-OR', 'Odisha'], ['IN-PB', 'Punjab'],
  ['IN-RJ', 'Rajasthan'], ['IN-SK', 'Sikkim'], ['IN-TN', 'Tamil Nadu'],
  ['IN-TG', 'Telangana'], ['IN-TR', 'Tripura'], ['IN-UP', 'Uttar Pradesh'],
  ['IN-UT', 'Uttarakhand'], ['IN-WB', 'West Bengal'],
  // Union territories
  ['IN-AN', 'Andaman and Nicobar Islands'], ['IN-CH', 'Chandigarh'],
  ['IN-DH', 'Dadra and Nagar Haveli and Daman and Diu'], ['IN-DL', 'Delhi'],
  ['IN-JK', 'Jammu and Kashmir'], ['IN-LA', 'Ladakh'], ['IN-LD', 'Lakshadweep'],
  ['IN-PY', 'Puducherry'],
];

const BBMP_ZONES = [
  'East', 'West', 'South', 'Yelahanka', 'Mahadevapura', 'Bommanahalli',
  'Rajarajeshwari Nagar', 'Dasarahalli',
];

/** Zone assignment for the 5 seeded wards (KGIS 243-ward delimitation). */
const WARD_ZONE: Record<string, string> = {
  'Yelahanka Satellite Town': 'Yelahanka',
  Hebbala: 'East',
  Vijayanagar: 'West',
  Domlur: 'East',
  Koramangala: 'South',
};

async function upsertUnit(unit: {
  level: string;
  name: string;
  code: string;
  parentId: Types.ObjectId | null;
  boundary?: unknown;
  centroid?: unknown;
}): Promise<Types.ObjectId> {
  const doc = await GeoUnit.findOneAndUpdate(
    { level: unit.level, code: unit.code },
    { $set: unit },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  return doc._id as Types.ObjectId;
}

function centroidOf(coords: number[][]): { type: 'Point'; coordinates: [number, number] } {
  let x = 0;
  let y = 0;
  for (const [lng, lat] of coords as Array<[number, number]>) {
    x += lng;
    y += lat;
  }
  return { type: 'Point', coordinates: [x / coords.length, y / coords.length] };
}

/** Idempotent geo hierarchy seed: India → states/UTs → Bengaluru → zones → wards. */
export async function seedGeo(): Promise<{ states: number; wards: number }> {
  const indiaId = await upsertUnit({ level: 'country', name: 'India', code: 'IN', parentId: null });

  const stateIds = new Map<string, Types.ObjectId>();
  for (const [code, name] of STATES) {
    stateIds.set(code, await upsertUnit({ level: 'state', name, code, parentId: indiaId }));
  }

  const bengaluruId = await upsertUnit({
    level: 'city',
    name: 'Bengaluru',
    code: 'BBMP',
    parentId: stateIds.get('IN-KA')!,
    centroid: { type: 'Point', coordinates: [77.5946, 12.9716] },
  });

  const zoneIds = new Map<string, Types.ObjectId>();
  for (const zone of BBMP_ZONES) {
    const code = `BBMP-${zone.toUpperCase().replace(/\s+/g, '_')}`;
    zoneIds.set(zone, await upsertUnit({ level: 'zone', name: `${zone} Zone`, code, parentId: bengaluruId }));
  }

  const geojson = JSON.parse(readFileSync(WARDS_GEOJSON, 'utf8')) as {
    features: Array<{
      properties: { KGISWardNo: string | number; KGISWardName: string };
      geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: number[][][] };
    }>;
  };

  let wards = 0;
  for (const feature of geojson.features) {
    const name = feature.properties.KGISWardName;
    const zone = WARD_ZONE[name];
    if (!zone) {
      logger.warn({ ward: name }, 'seed-geo: no zone mapping, skipping ward');
      continue;
    }
    await upsertUnit({
      level: 'ward',
      name,
      code: `BBMP-W${feature.properties.KGISWardNo}`,
      parentId: zoneIds.get(zone)!,
      boundary: feature.geometry,
      centroid: centroidOf(feature.geometry.coordinates[0] as number[][]),
    });
    wards += 1;
  }

  await GeoUnit.syncIndexes();
  return { states: STATES.length, wards };
}
