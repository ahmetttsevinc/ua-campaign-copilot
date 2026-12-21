import type { D1Database } from '@cloudflare/workers-types';
import { type AppDeps, buildApp, defaultDeps, type DefaultDepsOptions } from '../src/app.js';
import type { Db } from '../src/db/client.js';
import { openMemoryDb } from '../src/db/node.js';
import type { FraudStore } from '../src/sources/fraudCsv/loader.js';
import type { ToolContext, ToolEnv } from '../src/tools/types.js';
import { testConfig } from './helpers.js';

interface InjectOptions {
  method?: string;
  url: string;
  payload?: unknown;
  headers?: Record<string, string>;
}

/** Sends one request through the app and reads the whole response; for SSE that means until the stream ends. */
function injector(app: ReturnType<typeof buildApp>) {
  return async ({ method = 'GET', url, payload, headers = {} }: InjectOptions) => {
    const res = await app.request(url, {
      method,
      headers: payload === undefined ? headers : { 'content-type': 'application/json', ...headers },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    const body = await res.text();
    return { statusCode: res.status, headers: Object.fromEntries(res.headers), body, json: (): unknown => JSON.parse(body) };
  };
}

export interface Harness {
  app: { inject: ReturnType<typeof injector> };
  deps: AppDeps;
  db: Db;
  d1: D1Database;
  ctx: ToolEnv;
  close(): Promise<void>;
}

/** The real app on its own migrated and seeded in-memory D1, the engine used in production. */
export async function startHarness(
  envOverrides: Record<string, string> = {},
  opts: DefaultDepsOptions & { fraud?: FraudStore; providerFactory?: AppDeps['providerFactory'] } = {},
): Promise<Harness> {
  const { db, d1, close } = await openMemoryDb();
  const base = defaultDeps({ config: testConfig(envOverrides), db }, opts);
  const deps: AppDeps = {
    ...base,
    ...(opts.fraud ? { fraud: opts.fraud } : {}),
    ...(opts.providerFactory ? { providerFactory: opts.providerFactory } : {}),
  };
  return {
    app: { inject: injector(buildApp(deps)) },
    deps,
    db,
    d1,
    ctx: { db, fraud: deps.fraud, attribution: deps.attribution },
    close,
  };
}

export const ctxWithSignal = (ctx: Harness['ctx']): ToolContext => ({ ...ctx, signal: new AbortController().signal, deadlineAt: Date.now() + 5000 });
