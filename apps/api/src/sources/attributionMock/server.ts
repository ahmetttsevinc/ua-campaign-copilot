import { z } from 'zod';
import type { AttributionRow } from '../../db/seed/generate.js';
import { errorBody } from '../../lib/errors.js';
import type { AttributionApi } from './client.js';

/**
 * Stand-in for an external attribution provider (AppsFlyer/Adjust style). It owns its data and
 * uses its own campaign ids and snake_case payloads, and it is only ever reached through an HTTP
 * request and response, like a real vendor. The one shortcut: requests are handed over in
 * memory, because a Worker calling its own public hostname adds cost but no realism.
 */
export interface AttributionMockOptions {
  data: () => Record<string, AttributionRow[]>;
  failureRate: number;
  latencyMsMin: number;
  latencyMsMax: number;
  /** Injectable so tests can force or suppress faults deterministically. */
  random?: () => number;
}

const BASE_URL = 'https://attribution.example';

const StatsQuery = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export async function handleAttributionRequest(req: Request, opts: AttributionMockOptions): Promise<Response> {
  const random = opts.random ?? Math.random;
  const url = new URL(req.url);
  const id = /^\/campaigns\/([^/]+)\/stats$/.exec(url.pathname)?.[1];
  if (!id) return Response.json(errorBody('not_found', 'Unknown path'), { status: 404 });

  const latency = opts.latencyMsMin + random() * (opts.latencyMsMax - opts.latencyMsMin);
  if (latency > 0) await new Promise((r) => setTimeout(r, latency));

  if (random() < opts.failureRate) {
    return Response.json(errorBody('service_unavailable', 'Attribution provider temporarily unavailable'), { status: 503, headers: { 'retry-after': '1' } });
  }

  const query = StatsQuery.safeParse(Object.fromEntries(url.searchParams));
  if (!query.success) {
    return Response.json(errorBody('validation_error', 'from and to are required (YYYY-MM-DD)', query.error.issues), { status: 400 });
  }
  const attributionId = decodeURIComponent(id);
  const stats = opts.data()[attributionId];
  if (!stats) return Response.json(errorBody('not_found', `Unknown attribution campaign ${attributionId}`), { status: 404 });

  const { from, to } = query.data;
  return Response.json({ campaign_id: attributionId, from, to, stats: stats.filter((s) => s.date >= from && s.date <= to) });
}

export function createAttributionApi(opts: AttributionMockOptions): AttributionApi {
  return {
    baseUrl: BASE_URL,
    fetch(url, { signal }) {
      signal.throwIfAborted();
      // Like a real fetch, reject as soon as the caller gives up instead of waiting for the vendor.
      const aborted = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
      return Promise.race([handleAttributionRequest(new Request(url), opts), aborted]);
    },
  };
}
