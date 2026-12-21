import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LAST_7, PREV_7 } from '../src/db/seed/scenarios.js';
import { seedStatements } from '../src/db/seed/seed.js';
import { vendorFiles } from '../src/db/seed/vendorFiles.js';
import { startHarness, type Harness } from './toolHarness.js';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(() => h.close());

const all = async <T>(query: string, ...params: unknown[]) => (await h.d1.prepare(query).bind(...params).all<T>()).results;

describe('seeded database', () => {
  it('has 24 campaigns, one paused', async () => {
    expect(await all('SELECT status, count(*) AS n FROM campaigns GROUP BY status ORDER BY status')).toEqual([
      { status: 'active', n: 23 },
      { status: 'paused', n: 1 },
    ]);
  });

  it('confirms the S1 anomaly with plain SQL: cmp_007 is the top ROAS drop', async () => {
    const [top] = await all<{ campaign_id: string; roas_change_pct: number }>(
      `WITH w AS (
        SELECT campaign_id,
          sum(revenue_cents) FILTER (WHERE date BETWEEN ?1 AND ?2) * 1.0 / nullif(sum(spend_cents) FILTER (WHERE date BETWEEN ?1 AND ?2), 0) AS roas_before,
          sum(revenue_cents) FILTER (WHERE date BETWEEN ?3 AND ?4) * 1.0 / nullif(sum(spend_cents) FILTER (WHERE date BETWEEN ?3 AND ?4), 0) AS roas_after
        FROM campaign_daily_metrics GROUP BY campaign_id
      )
      SELECT campaign_id, (roas_after / roas_before - 1) * 100 AS roas_change_pct
      FROM w WHERE roas_after IS NOT NULL ORDER BY roas_change_pct LIMIT 1`,
      PREV_7.from, PREV_7.to, LAST_7.from, LAST_7.to,
    );
    expect(top?.campaign_id).toBe('cmp_007');
    expect(top?.roas_change_pct).toBeLessThan(-40);
  });

  it('has every campaign mapped to an attribution id', async () => {
    expect(await all('SELECT count(*) AS n FROM campaigns c JOIN campaign_id_mappings m ON m.internal_campaign_id = c.id')).toEqual([{ n: 24 }]);
  });

  it('can be seeded again without duplicates and without touching run history', async () => {
    await h.d1.prepare("INSERT INTO agent_runs (id, question, status, provider, model, prompt_version, created_at) VALUES ('keep', 'q', 'completed', 'fake', 'fake', 'v1', 1)").run();
    const before = await all('SELECT count(*) AS n FROM campaign_daily_metrics');
    await h.d1.batch(seedStatements().map((s) => h.d1.prepare(s)));
    expect(await all('SELECT count(*) AS n FROM campaign_daily_metrics')).toEqual(before);
    expect(await all("SELECT id FROM agent_runs WHERE id = 'keep'")).toHaveLength(1);
  });

  it('keeps every seed statement under the D1 size limit', () => {
    expect(Math.max(...seedStatements().map((s) => s.length))).toBeLessThan(100_000);
  });
});

describe('vendor files', () => {
  it('holds the fraud CSV and the attribution data', () => {
    const { fraudCsv, attribution } = vendorFiles();
    expect(fraudCsv.split('\n')[0]).toBe('date,campaign_id,country,suspicious_install_rate,median_ctit_seconds,flagged_sub_publishers');
    expect(fraudCsv).toMatch(/2026-11-01,cmp_007,US,0\.\d+,\d(\.\d)?,sp_4471;sp_9020/);
    expect(Object.keys(attribution)).toHaveLength(24);
  });
});
