import { describe, expect, it } from 'vitest';
import { generateDataset } from '../src/db/seed/generate.js';
import { LAST_7 } from '../src/db/seed/scenarios.js';
import { vendorFiles } from '../src/db/seed/vendorFiles.js';
import { type AttributionMockOptions, createAttributionApi } from '../src/sources/attributionMock/server.js';

const af = generateDataset().mappings[0]?.attributionCampaignId as string;

function call(path: string, opts: Partial<AttributionMockOptions> = {}, signal = new AbortController().signal) {
  const api = createAttributionApi({ data: () => vendorFiles().attribution, failureRate: 0, latencyMsMin: 0, latencyMsMax: 0, ...opts });
  return api.fetch(`${api.baseUrl}${path}`, { signal });
}
const stats = (id: string) => `/campaigns/${id}/stats?from=${LAST_7.from}&to=${LAST_7.to}`;

describe('mock attribution API', () => {
  it('serves vendor-shaped daily stats for a date range', async () => {
    const res = await call(stats(af));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { campaign_id: string; stats: object[] };
    expect(body.campaign_id).toBe(af);
    expect(body.stats).toHaveLength(7);
    expect(Object.keys(body.stats[0] ?? {}).sort()).toEqual(['d1_retention', 'd7_retention', 'date', 'installs', 'purchase_events']);
  });

  it('returns 404 for unknown ids and 400 for a missing range', async () => {
    expect((await call(stats('af_0000'))).status).toBe(404);
    expect((await call(`/campaigns/${af}/stats`)).status).toBe(400);
  });

  it('injects 503s at the configured rate with retry-after', async () => {
    const res = await call(stats(af), { failureRate: 1 });
    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('1');
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('service_unavailable');
  });

  it('injects latency within the configured range', async () => {
    const t = performance.now();
    await call(stats(af), { latencyMsMin: 150, latencyMsMax: 200 });
    expect(performance.now() - t).toBeGreaterThanOrEqual(145);
  });

  it('rejects as soon as the caller aborts, without waiting for the vendor', async () => {
    const t = performance.now();
    await expect(call(stats(af), { latencyMsMin: 5000, latencyMsMax: 5000 }, AbortSignal.timeout(50))).rejects.toThrow();
    expect(performance.now() - t).toBeLessThan(1000);
  });
});
