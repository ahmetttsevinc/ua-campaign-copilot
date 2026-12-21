# UA Campaign Copilot

An AI analyst for user acquisition (UA) teams. Ask a question in plain language, for example *"Which 3 campaigns had the
biggest ROAS drop last week, and why?"*, and an agent answers by querying three disconnected systems: the internal
campaign database, an external attribution provider, and a fraud vendor's export. Every number in the answer links back
to the step and the system it came from.

**Live demo: https://ua-campaign-copilot.asevinc.com**

> No key? Open **See a sample answer**. To ask your own questions, pick Claude or Nebius and paste an API key into the
> app. It stays in your browser tab and is never stored on the server.

![The answer view: summary, findings with before and after values, caveats, and the step-by-step trace on the right](docs/hero.png)

## Why it exists

A UA manager running dozens of campaigns spends hours every week explaining performance changes. The data they need is
split across systems that do not even agree on campaign IDs: spend and revenue live in the company database, installs
and retention in the attribution provider, fraud signals in a vendor's daily file. Joining them by hand is slow and
error prone, and an AI answer is only useful if they can check where each number came from.

UA Campaign Copilot does the joining and the explaining, and shows its work.

## How it works

### 1. Ask a question

The landscape is live data: each peak is a campaign, its height is ROAS, and it moves from the week before to last week.
Campaigns that changed by 15% or more are pinned. Pick a peak, an example, or type a question. If the server has no key
for the chosen model, the app asks for one.

![Home screen: headline, campaign landscape with two pinned ROAS drops, question box and example questions](docs/ask.png)

### 2. Watch the agent work

Steps stream in live. Round nodes are model decisions; square nodes are reads from a data source, each labelled with
the system it touched. Totals for time, tokens and cost update as it goes.

![A run in progress: three completed steps with source badges and live totals](docs/running.png)

### 3. Read the answer

Findings lead with the numbers: before → after, a small comparison bar, and the change coloured by meaning (a ROAS
drop is red, a CPI drop is green). Each cause has a one-line headline and expands to the full explanation.

![Findings: size of the change, before and after, likely cause and evidence links](docs/findings.png)

### 4. Check where every number came from

Each finding cites the steps that produced it. Hovering `Fraud vendor, step 4` draws a line to that step in the trace;
clicking opens it with the exact tool input and output. Steps cited by the answer carry a **Cited** badge.

![Clicking the step 4 link opens the fraud-signals step with its input and output JSON](docs/provenance-open.png)

### 5. Survive failures

Every step is saved before the next one starts. If the server dies mid-run, the run can be resumed: completed steps
are kept, nothing runs twice, and the trace marks where it picked up.

![A resumed run: steps 1 to 3 kept, a "Resumed after step 3" divider, then the remaining steps](docs/resume.png)

It also has a dark mode, which follows the system setting.

![The same answer in dark mode](docs/dark.png)

## Architecture

```mermaid
flowchart LR
  subgraph Web["Web app: React, TanStack Query, three.js"]
    UI[Question box, answer, findings] -->|POST /api/runs| API
    Trace[Step trace] -->|SSE /api/runs/:id/events| API
  end

  subgraph API["Cloudflare Worker: Hono, one Durable Object per run"]
    Routes[routes] --> Loop
    Loop["agent/loop.ts<br/>hand-written agent loop"] -->|chat| Provider{{LLMProvider}}
    Provider --> Anthropic[AnthropicProvider<br/>claude-haiku-5-5]
    Provider --> Nebius[NebiusProvider<br/>Qwen3-235B, OpenAI-compatible]
    Provider --> Fake[FakeProvider<br/>scripted, for tests]
    Loop -->|runTool: zod-validated| Tools[6 typed tools]
    Loop -->|persist every step| Steps[(agent_runs<br/>agent_steps)]
    Loop -->|events| Bus[EventBus] --> Routes
  end

  Tools --> PG[(D1:<br/>campaigns, daily metrics,<br/>ID mappings)]
  Tools -->|HTTP requests, retries, deadline| Mock[Attribution API<br/>own IDs, latency, 503s]
  Tools --> CSV[Fraud vendor CSV]
```

One question, end to end:

```mermaid
sequenceDiagram
  autonumber
  actor U as UA manager
  participant W as Web app
  participant A as API and agent loop
  participant DB as D1
  participant L as LLM
  participant T as Tools and sources
  U->>W: Ask a question (optional API key)
  W->>A: POST /api/runs
  A->>DB: Create run
  A-->>W: 202 with runId
  W->>A: Open SSE stream
  loop Until a final answer or a budget limit
    A->>L: Conversation so far and tool definitions
    L-->>A: Tool calls
    A->>DB: Save the LLM step
    A->>T: Run tools in parallel, inputs validated with zod
    T-->>A: Results (or structured errors)
    A->>DB: Save each tool step
    A-->>W: Step events
  end
  L-->>A: Final JSON answer
  A->>A: Validate with zod, repair if needed, grounding and data-gap checks
  A->>DB: Save the answer
  A-->>W: run_completed
```

**The loop** (`apps/api/src/agent/loop.ts`), in plain words:

1. Rebuild the conversation from the saved steps. A new run has none; a resumed run has some.
2. Finish whatever the last model turn asked for: run its pending tool calls, or validate its final answer.
3. Check the budgets (LLM steps, total tokens, wall time).
4. Call the provider through `withRetry`, which backs off with jitter on 429, 5xx and network errors and never
   retries 400 or 401.
5. Save the LLM step *before* acting on it, then run the requested tools concurrently. Each tool result is
   validated, saved as its own step, and returned to the model with a `step_N` reference.
6. On a final message, parse the JSON and validate it with zod, with up to 2 repair attempts. Then apply two
   code-level guardrails: the **grounding check** (every before/after number must match a tool output, otherwise
   confidence becomes `low`) and the **data-gap check** (any failed source must appear in the caveats).

The LLM never computes numbers. It chooses tools and parameters and explains the results; aggregation happens in SQL
and in the tools.

### Tools

| Tool | Source | Purpose |
|---|---|---|
| `list_campaigns` | D1 | Find campaigns by filters or by name (`search`), check status and last active date |
| `get_campaign_metrics` | D1 | Totals or daily spend, clicks, installs, revenue, CPI, ROAS |
| `compare_campaign_periods` | D1 | Before/after values with absolute and % changes, ranked by a metric |
| `resolve_campaign_id` | D1 mapping | `cmp_...` <-> `af_...`: the sources disagree on IDs |
| `get_attribution_data` | Attribution API over HTTP | Attributed installs, D1/D7 retention, purchases, discrepancy vs internal installs |
| `get_fraud_signals` | Vendor CSV | Suspicious install rate, click-to-install time, flagged sub-publishers, ready-made flags |

Outputs are compact (at most 50 rows, flagged when truncated). Input and output schemas live in
`packages/shared/src/schemas/tools.ts`; the JSON schemas the LLM sees are generated from the same zod schemas.

### The data

A deterministic generator produces 8 advertisers, 24 campaigns and 60 days of metrics ending on 2026-11-01, so "last
week" always means the same dates. Six documented scenarios are injected and serve as ground truth for the evals:

| ID | Campaign | Scenario |
|---|---|---|
| S1 | cmp_007 | ROAS down ~49% with stable installs; fraud vendor shows ~30% suspicious installs and click-to-install under 8 s |
| S2 | cmp_012 | Spend doubled, installs up only ~10%: CPI up ~86% |
| S3 | cmp_018 | Installs stable, D7 retention halved in attribution data |
| S4 | cmp_003 | Attribution reports ~40% fewer installs than internal data (tracking issue, not performance) |
| S5 | cmp_021 | Paused 10 days ago |
| S6 | cmp_001, 005, 010, 015, 020, 024 | Healthy controls: must not be flagged |

## Key design decisions

1. **Typed tools instead of generated SQL.** Generated SQL breaks on schema changes, is hard to evaluate, and is a
   security risk. Six parameterised tools behave the same across models, have unit tests against the seeded database,
   and their outputs are validated with zod. When an eval showed that Nebius could not find a campaign by name, the fix
   was a `search` parameter on `list_campaigns`, not a prompt trick.
2. **Provider abstraction with normalised messages.** `LLMProvider` has one method, `chat()`, and one internal message
   format. The Anthropic adapter (native tool use, adaptive thinking whose blocks are replayed verbatim) and the Nebius
   adapter (OpenAI-compatible function calling) translate to and from it. Switching models is a config change, proven
   by running the same 17 eval cases on both providers.
3. **Schema-first outputs with a repair loop and grounding check.** The final answer must match the `FinalAnswer` zod
   schema. Invalid answers get up to 2 repair prompts listing the exact zod errors, and are then marked
   `failed_validation`; the UI shows the raw text as a warning, never as an answer. Numbers that do not match any tool
   output lower confidence to `low`, and missing data is always reported in the caveats.
4. **Persist before proceed.** Every LLM call, tool call and repair is a row in `agent_steps`, written before the next
   LLM call. New and resumed runs share one code path that rebuilds state from those rows, so a crash anywhere is
   resumable and completed tool calls never run again. Each run lives in its own
   Durable Object; an alarm marks a run that was cut off as resumable, even if nobody has the page open.
5. **Deterministic seed with documented anomalies.** `scenarios.ts` holds both the injection parameters and the
   expected findings, and is imported by the seed, the tests and the evals.
6. **FakeProvider for deterministic agent tests.** A scripted `LLMProvider` drives the loop tests (happy path, invalid
   tool input, tool exceptions, repair, every budget, retries, resume after a crash, resuming a partly finished parallel
   batch) and the E2E suite. The agent loop is tested like any other code path, without API keys.

Other decisions worth knowing:

- **Cheap models by default.** `claude-haiku-5-5` ($0.10/$0.50 per 1M tokens) at low effort, and Nebius
  `Qwen/Qwen3-235B-A22B-Instruct-2507` ($0.20/$0.60), chosen from the tool-capable models listed by Token Factory's
  `/v1/models`. A typical run costs $0.002 to $0.005.
- **Keys are optional on the server.** Without them the app asks the user for a key, which is sent per request in the
  `x-llm-api-key` header and never stored or logged. That is what makes a public demo safe.
- **Token budget of 120k per run.** Each call resends the conversation, so broad questions need 55 to 65k tokens.
- **Vendor outages degrade instead of failing.** The attribution tool retries each campaign and stops waiting shortly
  before the tool timeout, returning partial results plus `dataGaps` rather than being killed and losing everything.
- **zod 4's `z.toJSONSchema`** generates the tool schemas (`zod-to-json-schema` does not support zod 4).
- **Tests, evals and E2E use their own freshly seeded databases**, so they are repeatable and never touch dev data or
  history. Unit tests and evals run on an in-memory D1.
- **Money is stored as integers** (cents, and micro-dollars for model costs), because SQLite has no decimal type.

## Evals

```bash
pnpm eval --provider all --judge              # 17 cases x 2 providers, about $0.15 (incl. judge) and 2 minutes
pnpm eval --provider anthropic --cases S1,adv-unknown-campaign
```

There are 17 cases in `evals/cases/` (one file each). They cover scenarios S1 to S6, plus adversarial cases: an unknown
campaign id, an ambiguous question, the attribution API down, and a period after the data ends. Each case states the
campaigns that must appear, the direction of change, cause keywords, campaigns that must not be flagged, required
tools and a step limit. Scorers:

- **expectations**: right campaigns, direction, cause and caveats, with nothing invented.
- **numeric**: every before/after number is within ±2% of ground truth computed *independently* from SQL and the raw
  vendor files, for the windows the agent actually queried.
- **toolUsage**: required sources used, step limit respected, no invented tools.
- **judge** (`--judge`, optional): an LLM grades the cause explanation from 1 to 5 against the reference, submitting
  its grade through a tool call validated with zod.

**Results** (full reports in [`evals/results/`](evals/results/)):

| Prompt | Provider | Pass rate | Numeric | Judge (avg) | Median cost/run | p50 latency |
|---|---|---|---|---|---|---|
| v1.0.0 | Claude Haiku 5.5 | 82% (14/17) | 100% | 4.7 | $0.0030 | 8.4 s |
| v1.0.0 | Nebius Qwen3-235B | 65% (11/17) | 85% | 3.8 | $0.0034 | 7.8 s |
| **v1.1.0** | **Claude Haiku 5.5** | **94% (16/17)** | 100% | 4.5 | $0.0029 | 7.9 s |
| **v1.1.0** | **Nebius Qwen3-235B** | **82% (14/17)** | 100% | 3.9 | $0.0031 | 7.9 s |

What the first run taught:

- **Tool gap.** Nebius passed the name "Tile Tide" as an advertiser id, got zero rows, and concluded the campaign did
  not exist. Fix: a `search` parameter on `list_campaigns`, plus a prompt rule for periods after the data end date.
  Because the model-facing contract changed, the prompt version was bumped to v1.1.0.
- **Grader bugs.** Two "failures" were the judge's own free-text JSON breaking on quotes; the judge now submits its
  grade through a tool call. The numeric scorer flagged a correct −34.5% because Nebius queried a 6-day window (it did
  date arithmetic for "last 5 days"); the scorer now checks numbers against the windows the agent actually used.
- **Remaining failures are real.** Claude occasionally makes a no-op call to a nonexistent `dummy` tool. The loop
  survives it and the answer is correct, but the tool-usage scorer counts it. Nebius misses the retention-based quality
  issue on the broad portfolio question, does not state its assumption on an ambiguous question, and still reports
  zeros for December 2026.

Results vary a little between runs because the models are not deterministic. Re-run before quoting a number.

## Tests

| Layer | Tool | Count | Scope |
|---|---|---|---|
| API | Vitest on in-memory D1 | 135 | Seed and scenarios, each tool against the seeded DB, attribution API faults, fraud CSV loader, retry classification, pricing, both provider adapters, repair, grounding, data gaps, budgets, the agent loop with `FakeProvider` (incl. resume), routes, SSE, per-request keys |
| Web | Vitest + Testing Library | 31 | SSE event reducer, formatting and sentiment, findings and cause expander, step trace and evidence links, answer states, resume button, API key field, landscape layout, sample answer |
| Evals | Vitest | 11 | The scorers themselves |
| E2E | Playwright | 7 | Ask, live steps, answer and findings, provenance links, history and reload, crash then Resume, API error shape, campaign to question, sample answer with the API down, 320 px phone |

The E2E suite runs the real Worker locally with the scripted provider and fresh databases. It uses the installed Google Chrome; set `PW_BUNDLED=1` after `npx playwright install chromium` to use Playwright's Chromium.

## Run it locally

```bash
cp .env.example .env               # optional: add ANTHROPIC_API_KEY / NEBIUS_API_KEY (or enter a key in the app)
pnpm install
pnpm db:migrate && pnpm db:seed    # local D1, no Docker needed
pnpm dev                           # Worker on :3001, web app on http://localhost:5173
```

| Command | What it does |
|---|---|
| `pnpm test` | Unit and integration tests for the API, web and eval scorers (Vitest) |
| `pnpm e2e` | Playwright end-to-end tests against the real Worker with the scripted `FakeProvider` |
| `pnpm eval --provider all [--judge]` | Eval suite against real models; writes `evals/reports/<timestamp>.md` and `.json` |
| `pnpm typecheck && pnpm lint` | Strict TypeScript and ESLint across the workspace |
| `pnpm ask "<question>" [--provider nebius]` | Ask the running API from the terminal and follow the run live |
| `pnpm tool <name> '<json>'` | Run a single agent tool against the dev database |
| `pnpm db:reset` | Drop, migrate and reseed the dev database |
| `pnpm sample:record <provider>` | Record the sample answer again (`anthropic`, `nebius` or `fake`) |

**Durability demos:**

```bash
npx wrangler dev --port 3001 --var KILL_AFTER_STEP:3 --var NODE_ENV:development          # every run crashes right after step 3; click Resume to finish it
npx wrangler dev --port 3001 --var ATTRIBUTION_FAILURE_RATE:1 --var NODE_ENV:development # the attribution API is down; the answer reports the data gap
```

Stopping the server mid-run and starting it again also gives the Resume button.

## Deployment

One Cloudflare Worker serves the web app and the API from the same origin, so there is no cold start and no CORS.
[`wrangler.jsonc`](wrangler.jsonc) describes all of it: static assets, the D1 database, the Durable Object that runs
the agent, and the custom domain. No API keys are configured on purpose: the app is public, so visitors enter their own.
Per-request logs are off because request headers can carry a visitor's key.

**Every push to `main` deploys to production** through Cloudflare Workers Builds. It runs `pnpm ci:check` (types, lint,
unit tests, build) and only then `pnpm ci:deploy` (database migrations, publish), so a failing check leaves the live
site untouched. The result shows up as a check on the commit. The E2E suite needs a browser and is not part of it: run `pnpm e2e` before pushing.

To set up your own copy, or deploy by hand:

```bash
npx wrangler login
npx wrangler d1 create ua-campaign-copilot   # first time only; put the id in wrangler.jsonc
pnpm deploy:db                               # migrations and demo data
pnpm run deploy                              # build and publish
```

## Configuration

All variables are validated with zod (`apps/api/src/config.ts`); the server refuses requests with a clear
message if something is invalid. API keys are the one exception: they may be missing. See [`.env.example`](.env.example).

| Variable | Default | Notes |
|---|---|---|
| `LLM_PROVIDER` | `anthropic` | `anthropic`, `nebius` or `fake`; each request can override it |
| `ANTHROPIC_API_KEY` / `NEBIUS_API_KEY` | unset | Optional. Without them, users enter a key in the app (per tab, never stored) |
| `ANTHROPIC_MODEL` / `ANTHROPIC_EFFORT` | `claude-haiku-5-5` / `low` | `claude-sonnet-5-5` for higher quality |
| `NEBIUS_BASE_URL` / `NEBIUS_MODEL` | Token Factory URL / `Qwen/Qwen3-235B-A22B-Instruct-2507` | OpenAI-compatible endpoint |
| `AGENT_MAX_STEPS` / `AGENT_MAX_TOKENS` / `AGENT_MAX_WALL_MS` | 10 / 120000 / 90000 | Per-run budgets |
| `TOOL_TIMEOUT_MS` / `MAX_RETRIES` | 5000 / 3 | Per tool call / per LLM call |
| `ATTRIBUTION_FAILURE_RATE`, `ATTRIBUTION_LATENCY_MS_MIN/MAX` | 0.1, 200 to 800 | Fault injection in the attribution API |
| `KILL_AFTER_STEP` | unset | Dev-only crash simulation, rejected in production |

## Project layout

```
packages/shared   zod schemas shared by API, web and evals (tools, runs, events, final answer)
apps/api          The Worker: Hono API, agent loop, LLM providers, tools, data sources, persistence, seed
apps/web          React app; e2e/ holds the Playwright suite
evals             cases/, scorers/, runner.ts, results/ (committed snapshots), reports/ (generated)
docs              Screenshots used in this README
```

## Next steps

- **Durable execution engine.** Replace the custom persistence and resume with Temporal or Inngest once there is more
  than one workflow; the step model maps directly onto activities.
- **Prompt caching** for the system prompt and tool definitions, and slimmer tool outputs, to cut input tokens (each
  call resends the conversation).
- **Eval gate in CI.** Block merges when the pass rate drops for the current prompt version, and run the suite several
  times to report variance instead of a single number.
- **OpenTelemetry spans** for LLM and tool calls instead of only the step table.
- **Auth, real connectors** (AppsFlyer, Adjust, a real fraud vendor) and a shared semantic layer of metric definitions.
- **A Slack interface**, because UA managers live there.
