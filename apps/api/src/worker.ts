import { DurableObject } from 'cloudflare:workers';
import type { D1Database, DurableObjectNamespace } from '@cloudflare/workers-types';
import { activeRuns } from './agent/loop.js';
import { failInterruptedRun } from './agent/persistence.js';
import { type AppDeps, buildApp, defaultDeps } from './app.js';
import { parseConfig } from './config.js';
import { createDb } from './db/client.js';

/** Bindings from wrangler.jsonc. Plain variables are read, and validated, by parseConfig. */
export interface Env {
  DB: D1Database;
  RUNS: DurableObjectNamespace<RunObject>;
}

const appDeps = (env: Env): AppDeps => defaultDeps({ config: parseConfig(env), db: createDb(env.DB) });

const WATCHDOG_MS = 60_000;
const RUN_ID = 'runId';

/**
 * One Durable Object per run. A Worker may be stopped soon after it responds, but a run takes up
 * to 90 seconds and streams to anyone watching; the object gives the loop a place to keep
 * running and puts its subscribers in the same process. All state that matters is in D1, so if
 * the object is restarted the run becomes resumable instead of being lost.
 */
export class RunObject extends DurableObject<Env> {
  private readonly deps = appDeps(this.env);
  /** Requests that are about to start the loop; the run is "running" before the loop is. */
  private launching = 0;

  override async fetch(req: Request): Promise<Response> {
    const runId = this.ctx.id.name;
    if (!runId) throw new Error('Runs must be addressed by name');
    const app = buildApp({ ...this.deps, newRunId: () => runId, background: (work) => this.ctx.waitUntil(work) });

    if (req.method !== 'POST') {
      // Nobody else can execute this run, so "running" without a loop here means it was cut off.
      if (!activeRuns.has(runId) && this.launching === 0) await failInterruptedRun(this.deps.db, runId);
      return app.fetch(req);
    }
    this.launching++;
    try {
      const res = await app.fetch(req);
      if (res.status === 202) {
        // Alarms outlive restarts, so an interrupted run is noticed even if nobody opens it.
        await this.ctx.storage.put(RUN_ID, runId);
        await this.ctx.storage.setAlarm(Date.now() + WATCHDOG_MS);
      }
      return res;
    } finally {
      this.launching--;
    }
  }

  override async alarm(): Promise<void> {
    const runId = await this.ctx.storage.get<string>(RUN_ID);
    if (!runId) return;
    if (activeRuns.has(runId)) {
      await this.ctx.storage.setAlarm(Date.now() + WATCHDOG_MS);
      return;
    }
    if (await failInterruptedRun(this.deps.db, runId)) console.warn(JSON.stringify({ message: 'run was interrupted', runId }));
    await this.ctx.storage.deleteAll();
  }
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const RUN_PATH = new RegExp(`^/runs/(${UUID})(?:/|$)`, 'i');

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    // Static files are served before this code runs (see assets in wrangler.jsonc).
    if (!url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    url.pathname = url.pathname.slice('/api'.length);
    const inner = new Request(url, req);

    const runId = RUN_PATH.exec(url.pathname)?.[1]?.toLowerCase() ?? (req.method === 'POST' && url.pathname === '/runs' ? crypto.randomUUID() : null);
    return runId ? env.RUNS.getByName(runId).fetch(inner) : buildApp(appDeps(env)).fetch(inner);
  },
};
