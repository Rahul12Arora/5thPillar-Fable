import { connectMongo, disconnectMongo } from '../lib/db.js';
import { disconnectRedis } from '../lib/redis.js';
import { logger } from '../lib/logger.js';
import { seedGeo } from './seed-geo.js';
import { prepareSeedRuntime, seedDemo, seedDemoEngagement, seedDemoPolls, seedDemoRoles } from './seed-demo.js';

/**
 * Seed entrypoint (`pnpm seed`). Idempotent. Seeds the geo hierarchy
 * (India → 36 states/UTs → Bengaluru → BBMP zones → 5 real wards), the §5.17
 * categories, and the demo dataset (§12 — grows with each milestone).
 */
async function main(): Promise<void> {
  await connectMongo();
  prepareSeedRuntime();
  const geo = await seedGeo();
  logger.info(geo, 'seed: geo hierarchy ready (India → states/UTs → Bengaluru → zones → wards)');
  await seedDemo();
  await seedDemoPolls();
  await seedDemoEngagement();
  await seedDemoRoles();
  await disconnectMongo();
  await disconnectRedis(); // trending recompute holds a Redis connection open
}

main().catch((err) => {
  logger.error({ err }, 'seed failed');
  process.exit(1);
});
