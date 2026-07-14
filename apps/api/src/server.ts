import { createApp } from './app.js';
import { env } from './config/env.js';
import { connectMongo, disconnectMongo } from './lib/db.js';
import { disconnectRedis, getRedis } from './lib/redis.js';
import { startWorkers, stopWorkers } from './lib/queue.js';
import { logger } from './lib/logger.js';

async function main(): Promise<void> {
  // Dependencies connect eagerly but non-fatally: the API boots without them
  // and reports via /health/ready until they come up (docker compose up).
  await connectMongo().catch((err) => logger.warn({ err: err.message }, 'mongo not available yet'));
  await getRedis()
    .connect()
    .catch((err) => logger.warn({ err: err.message }, 'redis not available yet'));

  const app = createApp();
  startWorkers(); // BullMQ workers ride along in the monolith (§4)
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT }, 'api listening');
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'shutting down');
    server.close();
    await Promise.allSettled([stopWorkers(), disconnectMongo(), disconnectRedis()]);
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void main();
