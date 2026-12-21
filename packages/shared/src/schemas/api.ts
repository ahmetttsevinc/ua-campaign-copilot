import { z } from 'zod';
import { Campaign, CampaignStatus, IsoDate, Platform } from './domain.js';

/** One error shape for every route (PRD section 9). */
export const ApiError = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiError>;

export const ListCampaignsQuery = z
  .object({
    advertiserId: z.string().optional(),
    country: z.string().length(2).toUpperCase().optional(),
    platform: Platform.optional(),
    status: CampaignStatus.optional(),
  })
  .strict();
export type ListCampaignsQuery = z.infer<typeof ListCampaignsQuery>;

export const ListCampaignsResponse = z.object({
  campaigns: z.array(Campaign),
  dataEndDate: z.string(),
});
export type ListCampaignsResponse = z.infer<typeof ListCampaignsResponse>;

const PulsePeriod = z.object({ from: IsoDate, to: IsoDate });
/** Week-over-week ROAS for every campaign: what the landscape on the home page is drawn from. */
export const CampaignPulse = z.object({
  before: PulsePeriod,
  after: PulsePeriod,
  campaigns: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      status: CampaignStatus,
      spendUsd: z.number(),
      /** Null when a campaign had no spend in that week. */
      roasBefore: z.number().nullable(),
      roasAfter: z.number().nullable(),
      roasChangePct: z.number().nullable(),
    }),
  ),
});
export type CampaignPulse = z.infer<typeof CampaignPulse>;

export const HealthResponse = z.object({
  status: z.enum(['ok', 'degraded']),
  db: z.object({ ok: z.boolean(), error: z.string().optional() }),
  /** The server's default provider. */
  provider: z.object({
    name: z.enum(['anthropic', 'nebius', 'fake']),
    model: z.string(),
    configured: z.boolean(),
  }),
  /** Every selectable provider; serverKey=false means the UI must ask the user for a key. */
  providers: z.array(z.object({ name: z.enum(['anthropic', 'nebius', 'fake']), model: z.string(), serverKey: z.boolean() })),
});

/** Header carrying a user-supplied provider key for one request. Never persisted or logged. */
export const API_KEY_HEADER = 'x-llm-api-key';
export type HealthResponse = z.infer<typeof HealthResponse>;
