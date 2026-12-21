import {
  AgentEvent,
  API_KEY_HEADER,
  CreateRunBody,
  CreateRunResponse,
  ListRunsQuery,
  ListRunsResponse,
  type ProviderName,
  ProviderName as ProviderNameSchema,
} from '@copilot/shared';
import type { Hono } from 'hono';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { type AgentDeps, isResumable, RunAlreadyActiveError, startRun } from '../agent/loop.js';
import { getRunRow, listRuns, loadRun } from '../agent/persistence.js';
import { resumeRun, RunNotFoundError, RunNotResumableError } from '../agent/resume.js';
import { HttpError } from '../lib/errors.js';
import { ProviderNotConfiguredError } from '../llm/registry.js';

export class SimulatedCrashError extends Error {}

const MAX_BODY_BYTES = 32_000;

// Header, not body: keeps the key out of the persisted request shape and out of any body logging.
const UserKey = z.string().trim().min(10, 'API key looks too short').max(500).optional();
function userKeyFrom(raw: string | undefined): string | undefined {
  const parsed = UserKey.safeParse(raw?.trim() ? raw : undefined);
  if (!parsed.success) throw new HttpError(400, 'invalid_api_key', parsed.error.issues[0]?.message ?? 'Invalid API key');
  return parsed.data;
}

async function readJson(req: Request): Promise<unknown> {
  // The declared size is enough to turn away honest mistakes before buffering them.
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) throw new HttpError(413, 'bad_request', 'Request body is too large');
  try {
    return await req.json();
  } catch {
    throw new HttpError(400, 'bad_request', 'Request body must be valid JSON');
  }
}

const RunParams = z.object({ id: z.uuid({ message: 'Run id must be a UUID' }) });

export function runRoutes(app: Hono, deps: AppDeps) {
  const { config, db, events } = deps;

  /** Builds per-run agent dependencies; the provider is chosen per request (or from config). */
  const agentDeps = (providerName: ProviderName, userKey?: string): AgentDeps => {
    let provider;
    try {
      provider = deps.providerFactory(providerName, userKey);
    } catch (err) {
      if (err instanceof ProviderNotConfiguredError) {
        throw new HttpError(400, 'provider_not_configured', `Provider "${providerName}" is not configured: ${err.message}`);
      }
      throw err;
    }
    const killAfter = config.KILL_AFTER_STEP;
    return {
      db,
      provider,
      events,
      // Dev-only crash simulation for the resume demo. A resumed run continues past step N,
      // so it never trips the same switch twice.
      ...(killAfter !== undefined
        ? {
            afterStep: (step) => {
              if (step.stepNumber === killAfter) throw new SimulatedCrashError(`Simulated crash after step ${killAfter} (KILL_AFTER_STEP=${killAfter})`);
            },
          }
        : {}),
      toolCtx: { db, fraud: deps.fraud, attribution: deps.attribution },
      budget: { maxSteps: config.AGENT_MAX_STEPS, maxTokens: config.AGENT_MAX_TOKENS, maxWallMs: config.AGENT_MAX_WALL_MS },
      toolTimeoutMs: config.TOOL_TIMEOUT_MS,
      retry: { maxAttempts: config.MAX_RETRIES, baseDelayMs: 500 },
    };
  };

  /** The loop runs in the background; clients follow it via SSE or polling. */
  const runInBackground = (runId: string, done: Promise<void>) =>
    deps.background(
      done.catch((err: unknown) => console.error(JSON.stringify({ message: 'agent run crashed outside the loop', runId, error: String(err) }))),
    );

  app.post('/runs', async (c) => {
    const body = CreateRunBody.parse(await readJson(c.req.raw));
    const agent = agentDeps(body.provider ?? config.LLM_PROVIDER, userKeyFrom(c.req.header(API_KEY_HEADER)));
    const { runId, done } = await startRun(agent, body.question, deps.newRunId());
    runInBackground(runId, done);
    return c.json(CreateRunResponse.parse({ runId }), 202);
  });

  app.post('/runs/:id/resume', async (c) => {
    const { id } = RunParams.parse(c.req.param());
    const run = await getRunRow(db, id);
    if (!run) throw new HttpError(404, 'not_found', `Run ${id} not found`);
    // Resume with the provider that started the run: switching models mid-conversation would
    // make the trace and cost attribution misleading.
    const provider = ProviderNameSchema.safeParse(run.provider);
    if (!provider.success) throw new HttpError(409, 'not_resumable', `Run ${id} used unknown provider "${run.provider}"`);
    try {
      const { done } = await resumeRun(agentDeps(provider.data, userKeyFrom(c.req.header(API_KEY_HEADER))), id);
      runInBackground(id, done);
    } catch (err) {
      if (err instanceof RunNotFoundError) throw new HttpError(404, 'not_found', err.message);
      if (err instanceof RunNotResumableError || err instanceof RunAlreadyActiveError) throw new HttpError(409, 'not_resumable', err.message);
      throw err;
    }
    return c.json(CreateRunResponse.parse({ runId: id }), 202);
  });

  app.get('/runs', async (c) => {
    const { limit } = ListRunsQuery.parse(c.req.query());
    return c.json(ListRunsResponse.parse({ runs: await listRuns(db, limit) }));
  });

  app.get('/runs/:id', async (c) => {
    const { id } = RunParams.parse(c.req.param());
    const run = await loadRun(db, id, isResumable);
    if (!run) throw new HttpError(404, 'not_found', `Run ${id} not found`);
    return c.json(run);
  });

  /**
   * Server-Sent Events. On connect it replays persisted steps (so a late subscriber or a
   * reconnect sees the full trace), then forwards live events until the run ends.
   */
  app.get('/runs/:id/events', async (c) => {
    const { id } = RunParams.parse(c.req.param());

    // Subscribe before reading the DB so no event can fall between snapshot and live stream.
    const buffered: AgentEvent[] = [];
    let forward: ((e: AgentEvent) => void) | null = null;
    const unsubscribe = events.subscribe(id, (e) => (forward ? forward(e) : buffered.push(e)));

    let run;
    try {
      run = await loadRun(db, id, isResumable);
      if (!run) throw new HttpError(404, 'not_found', `Run ${id} not found`);
    } catch (err) {
      unsubscribe();
      throw err;
    }
    const { steps, finalAnswer: _f, resumable: _r, ...summary } = run;
    const snapshot = run;

    const encoder = new TextEncoder();
    const sentSteps = new Set<number>();
    let closed = false;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    const stop = () => {
      closed = true;
      clearInterval(heartbeat);
      unsubscribe();
    };

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const send = (event: AgentEvent) => {
          if (closed) return;
          if (event.type === 'step_completed') {
            if (sentSteps.has(event.step.stepNumber)) return;
            sentSteps.add(event.step.stepNumber);
          }
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(AgentEvent.parse(event))}\n\n`));
          if (event.type === 'run_completed' || event.type === 'run_failed') {
            stop();
            controller.close();
          }
        };

        for (const step of steps) send({ type: 'step_completed', runId: id, step, run: summary });
        if (snapshot.status !== 'running') {
          send({ type: snapshot.status === 'completed' ? 'run_completed' : 'run_failed', runId: id, run: snapshot });
          return;
        }
        heartbeat = setInterval(() => controller.enqueue(encoder.encode(': ping\n\n')), 15_000);
        for (const e of buffered) send(e);
        forward = send;
      },
      // The browser went away; the run itself carries on.
      cancel: stop,
    });

    return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform' } });
  });
}
