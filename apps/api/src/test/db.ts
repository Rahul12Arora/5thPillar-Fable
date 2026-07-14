import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';

let mongod: MongoMemoryReplSet | null = null;

/** Single-node in-memory replica set — vote casting uses transactions (§7.3). */
export async function startTestDb(): Promise<void> {
  mongod = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongod.getUri('fifthpillar-test'));
}

export async function stopTestDb(): Promise<void> {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
}
