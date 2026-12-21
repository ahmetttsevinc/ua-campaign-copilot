import { index, integer, primaryKey, sqliteTable, text, unique } from 'drizzle-orm/sqlite-core';

// SQLite (Cloudflare D1) has no decimal type, and summing floats drifts. Money is therefore
// stored as integers: cents for campaign metrics, millionths of a dollar for model costs.

const now = () => new Date();
const uuid = () => crypto.randomUUID();

export const advertisers = sqliteTable('advertisers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  vertical: text('vertical', { enum: ['gaming', 'fintech', 'shopping', 'streaming'] }).notNull(),
});

export const campaigns = sqliteTable('campaigns', {
  id: text('id').primaryKey(),
  advertiserId: text('advertiser_id')
    .notNull()
    .references(() => advertisers.id),
  name: text('name').notNull(),
  country: text('country').notNull(),
  platform: text('platform', { enum: ['ios', 'android'] }).notNull(),
  payoutModel: text('payout_model', { enum: ['cpi', 'cpa'] }).notNull(),
  status: text('status', { enum: ['active', 'paused'] }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
});

// CPI and ROAS are deliberately not stored: they are ratios of sums and must be
// recomputed per aggregation window, otherwise averaging daily ratios gives wrong answers.
export const campaignDailyMetrics = sqliteTable(
  'campaign_daily_metrics',
  {
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id),
    /** ISO YYYY-MM-DD, so string comparison is date comparison. */
    date: text('date').notNull(),
    spendCents: integer('spend_cents').notNull(),
    clicks: integer('clicks').notNull(),
    installs: integer('installs').notNull(),
    revenueCents: integer('revenue_cents').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.campaignId, t.date] }),
    // Most questions are "all campaigns in a date window"; the PK leads with campaign_id,
    // so it cannot serve range scans on date alone.
    index('campaign_daily_metrics_date_idx').on(t.date),
  ],
);

export const campaignIdMappings = sqliteTable(
  'campaign_id_mappings',
  {
    internalCampaignId: text('internal_campaign_id')
      .notNull()
      .references(() => campaigns.id),
    attributionCampaignId: text('attribution_campaign_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.internalCampaignId, t.attributionCampaignId] }),
    // Lookups go both ways (internal -> attribution and back).
    unique('campaign_id_mappings_attribution_uq').on(t.attributionCampaignId),
  ],
);

export const agentRuns = sqliteTable(
  'agent_runs',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    question: text('question').notNull(),
    status: text('status', {
      enum: ['running', 'completed', 'failed', 'failed_validation', 'budget_exceeded', 'max_steps_exceeded'],
    }).notNull(),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    promptVersion: text('prompt_version').notNull(),
    finalAnswer: text('final_answer', { mode: 'json' }),
    error: text('error'),
    totalInputTokens: integer('total_input_tokens').notNull().default(0),
    totalOutputTokens: integer('total_output_tokens').notNull().default(0),
    totalCostMicros: integer('total_cost_micros').notNull().default(0),
    totalLatencyMs: integer('total_latency_ms').notNull().default(0),
    retries: integer('retries').notNull().default(0),
    repairs: integer('repairs').notNull().default(0),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(now),
    completedAt: integer('completed_at', { mode: 'timestamp_ms' }),
  },
  // The history list is "newest first"; without this every page view scans the table.
  (t) => [index('agent_runs_created_at_idx').on(t.createdAt)],
);

export const agentSteps = sqliteTable(
  'agent_steps',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    runId: text('run_id')
      .notNull()
      .references(() => agentRuns.id, { onDelete: 'cascade' }),
    stepNumber: integer('step_number').notNull(),
    type: text('type', { enum: ['llm_call', 'tool_call', 'repair'] }).notNull(),
    toolName: text('tool_name'),
    input: text('input', { mode: 'json' }),
    output: text('output', { mode: 'json' }),
    isError: integer('is_error', { mode: 'boolean' }).notNull().default(false),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    costMicros: integer('cost_micros').notNull().default(0),
    latencyMs: integer('latency_ms').notNull().default(0),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(now),
  },
  (t) => [
    // Doubles as an idempotency guard (a resumed run cannot write the same step twice) and
    // as the index for the main access path: load all steps of a run in order.
    unique('agent_steps_run_step_uq').on(t.runId, t.stepNumber),
  ],
);
