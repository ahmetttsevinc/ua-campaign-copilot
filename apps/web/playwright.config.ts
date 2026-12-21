import { defineConfig, devices } from '@playwright/test';

/**
 * E2E runs against the real Worker (site, API, D1 and Durable Objects, exactly as deployed) with
 * the scripted FakeProvider: no network calls to any LLM. Two instances, each with its own fresh
 * database: a normal one, and one with KILL_AFTER_STEP=3 for the crash/resume flow.
 */
export const PORTS = { app: 3101, crash: 3102 } as const;

const worker = (port: number, state: string, vars = '') => {
  const db = `ua-campaign-copilot --local --persist-to ${state}`;
  return {
    command: [
      `rm -rf ${state}`,
      `npx wrangler d1 migrations apply ${db}`,
      `npx wrangler d1 execute ${db} --yes --file .wrangler/seed.sql`,
      // The inspector port must differ too, or the second instance cannot start.
      `npx wrangler dev --port ${port} --inspector-port ${port + 1000} --persist-to ${state} --env-file apps/web/e2e/worker.env --var NODE_ENV:test ${vars}`,
    ].join(' && '),
    cwd: '../..',
    env: { CI: '1', WRANGLER_SEND_METRICS: 'false' },
    url: `http://localhost:${port}/api/health`,
    reuseExistingServer: false,
    timeout: 90_000,
  };
};

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORTS.app}`,
    trace: 'retain-on-failure',
    // Local default: the installed Google Chrome (no browser download). PW_BUNDLED=1 uses Playwright's own Chromium.
    ...(process.env.PW_BUNDLED ? devices['Desktop Chrome'] : { ...devices['Desktop Chrome'], channel: 'chrome' }),
    viewport: { width: 1440, height: 900 },
  },
  webServer: [worker(PORTS.app, '.wrangler/e2e'), worker(PORTS.crash, '.wrangler/e2e-crash', '--var KILL_AFTER_STEP:3')],
});
