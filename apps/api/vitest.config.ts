import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // mongodb-memory-server downloads a mongod binary on first run.
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
