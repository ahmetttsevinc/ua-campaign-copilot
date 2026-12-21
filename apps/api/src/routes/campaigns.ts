import { CampaignPulse, ListCampaignsQuery, ListCampaignsResponse, MAX_ROWS } from '@copilot/shared';
import type { Hono } from 'hono';
import type { AppDeps } from '../app.js';
import { DATA_END_DATE, LAST_7, PREV_7 } from '../db/seed/scenarios.js';
import { comparePeriods } from '../tools/compareCampaignPeriods.js';
import { queryCampaigns } from '../tools/listCampaigns.js';

export function campaignRoutes(app: Hono, { db }: AppDeps) {
  app.get('/campaigns', async (c) => {
    const rows = await queryCampaigns(db, ListCampaignsQuery.parse(c.req.query()));
    return c.json(
      ListCampaignsResponse.parse({
        campaigns: rows.map((r) => ({
          id: r.id,
          advertiserId: r.advertiser_id,
          advertiserName: r.advertiser_name,
          vertical: r.vertical,
          name: r.name,
          country: r.country,
          platform: r.platform,
          payoutModel: r.payout_model,
          status: r.status,
          createdAt: r.created_at.toISOString(),
        })),
        dataEndDate: DATA_END_DATE,
      }),
    );
  });

  app.get('/campaigns/pulse', async (c) => {
    const { rows } = await comparePeriods(db, { before: PREV_7, after: LAST_7, sortBy: 'roas', order: 'largest_decrease_first', limit: MAX_ROWS });
    return c.json(
      CampaignPulse.parse({
        before: PREV_7,
        after: LAST_7,
        campaigns: rows.map((r) => ({
          id: r.campaignId,
          name: r.campaignName,
          status: r.status,
          spendUsd: r.after.spendUsd,
          roasBefore: r.before.roas,
          roasAfter: r.after.roas,
          roasChangePct: r.changePct.roas,
        })),
      }),
    );
  });
}
