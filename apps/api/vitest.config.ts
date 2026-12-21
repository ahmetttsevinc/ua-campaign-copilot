import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Every file opens its own in-memory database, so files can run in parallel.
  test: { include: ['test/**/*.test.ts'], hookTimeout: 30_000 },
});
