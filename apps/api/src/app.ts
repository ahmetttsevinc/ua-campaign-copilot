import type { ProviderName } from '@copilot/shared';
import { Hono } from 'hono';
import { ZodError } from 'zod';
import { EventBus } from './agent/events.js';
import type { Config } from './config.js';
import type { Db } from './db/client.js';
import { vendorFiles } from './db/seed/vendorFiles.js';
import { errorBody, HttpError } from './lib/errors.js';
import type { LLMProvider } from './llm/provider.js';
import { createProvider } from './llm/registry.js';
import { campaignRoutes } from './routes/campaigns.js';
import { healthRoutes } from './routes/health.js';
import { runRoutes } from './routes/runs.js';
import type { AttributionApi } from './sources/attributionMock/client.js';
import { type AttributionMockOptions, createAttributionApi } from './sources/attributionMock/server.js';
import { createFraudStore, type FraudStore } from './sources/fraudCsv/loader.js';

export interface AppDeps {
  config: Config;
  db: Db;
  fraud: FraudStore;
  attribution: AttributionApi;
  events: EventBus;
  /** Tests swap in a FakeProvider; production uses the registry. */
  providerFactory: (name: ProviderName, userKey?: string) => LLMProvider;
  /** A Durable Object passes its own id, so a run and the object that executes it share one name. */
  newRunId: () => string;
  /** Tells the host about work that outlives the response. */
  background: (work: Promise<unknown>) => void;
}

export interface DefaultDepsOptions {
  /** Tests override the vendor's randomness to force or suppress injected faults. */
  attributionRandom?: AttributionMockOptions['random'];
}

export function defaultDeps({ config, db }: Pick<AppDeps, 'config' | 'db'>, opts: DefaultDepsOptions = {}): AppDeps {
  return {
    config,
    db,
    fraud: createFraudStore(() => vendorFiles().fraudCsv),
    attribution: createAttributionApi({
      data: () => vendorFiles().attribution,
      failureRate: config.ATTRIBUTION_FAILURE_RATE,
      latencyMsMin: config.ATTRIBUTION_LATENCY_MS_MIN,
      latencyMsMax: config.ATTRIBUTION_LATENCY_MS_MAX,
      ...(opts.attributionRandom ? { random: opts.attributionRandom } : {}),
    }),
    events: new EventBus(),
    providerFactory: (name, userKey) => createProvider(name, config, userKey),
    newRunId: () => crypto.randomUUID(),
    background: () => undefined,
  };
}

/** The HTTP API as a plain Request -> Response app, so tests and the Worker drive the same code. */
export function buildApp(deps: AppDeps): Hono {
  const app = new Hono();

  app.onError((err) => {
    if (err instanceof HttpError) return Response.json(errorBody(err.code, err.message, err.details), { status: err.statusCode });
    if (err instanceof ZodError) return Response.json(errorBody('validation_error', 'Request validation failed', err.issues), { status: 400 });
    console.error(JSON.stringify({ message: 'unhandled error', error: err.message, stack: err.stack }));
    return Response.json(errorBody('internal_error', 'Internal server error'), { status: 500 });
  });
  app.notFound((c) => c.json(errorBody('not_found', `Route ${c.req.method} ${c.req.path} not found`), 404));

  healthRoutes(app, deps);
  campaignRoutes(app, deps);
  runRoutes(app, deps);
  return app;
}
