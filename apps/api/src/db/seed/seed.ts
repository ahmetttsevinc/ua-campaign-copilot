import { addDays } from '../../lib/dates.js';
import { ADVERTISERS, CAMPAIGNS } from './catalog.js';
import { generateDataset } from './generate.js';
import { DATA_START_DATE, INJECTIONS } from './scenarios.js';

type Value = string | number;
const literal = (v: Value) => (typeof v === 'number' ? String(v) : `'${v.replaceAll("'", "''")}'`);
const cents = (usd: number) => Math.round(usd * 100);

function inserts(table: string, columns: string[], rows: Value[][]): string[] {
  const out: string[] = [];
  // Chunked to stay well under D1's 100 kB limit per statement.
  for (let i = 0; i < rows.length; i += 200) {
    const values = rows.slice(i, i + 200).map((r) => `(${r.map(literal).join(',')})`);
    out.push(`INSERT INTO ${table} (${columns.join(', ')}) VALUES ${values.join(',')}`);
  }
  return out;
}

/**
 * The whole dataset as SQL. Plain statements rather than ORM calls, because the same text has to
 * reach local, test and production databases through different doors (wrangler or a binding).
 * Idempotent: rewrites the domain tables and leaves agent history alone. Every value comes from
 * our own generator, never from user input.
 */
export function seedStatements(): string[] {
  const data = generateDataset();
  return [
    // Children first, so foreign keys hold at every step.
    'DELETE FROM campaign_daily_metrics',
    'DELETE FROM campaign_id_mappings',
    'DELETE FROM campaigns',
    'DELETE FROM advertisers',
    ...inserts('advertisers', ['id', 'name', 'vertical'], ADVERTISERS.map((a) => [a.id, a.name, a.vertical])),
    ...inserts(
      'campaigns',
      ['id', 'advertiser_id', 'name', 'country', 'platform', 'payout_model', 'status', 'created_at'],
      CAMPAIGNS.map((c, i) => [
        c.id,
        c.advertiserId,
        c.name,
        c.country,
        c.platform,
        c.payoutModel,
        c.id === INJECTIONS.S5.campaignId ? 'paused' : 'active',
        // Staggered creation dates, all before the data window starts.
        Date.parse(`${addDays(DATA_START_DATE, -3 * (i + 1))}T09:00:00Z`),
      ]),
    ),
    ...inserts('campaign_id_mappings', ['internal_campaign_id', 'attribution_campaign_id'], data.mappings.map((m) => [m.internalCampaignId, m.attributionCampaignId])),
    ...inserts(
      'campaign_daily_metrics',
      ['campaign_id', 'date', 'spend_cents', 'clicks', 'installs', 'revenue_cents'],
      data.metrics.map((m) => [m.campaignId, m.date, cents(m.spendUsd), m.clicks, m.installs, cents(m.revenueUsd)]),
    ),
  ];
}
