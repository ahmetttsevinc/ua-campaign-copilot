// Records the sample answer shown on the home page: one finished run, saved as JSON.
//   pnpm sample:record anthropic|nebius   (needs that provider's key in .env, costs under a cent)
//   pnpm sample:record fake               (real tools and numbers, scripted model text; the UI says so)
// Re-run it when the prompt, the tools or the answer schema change.
import { writeFile } from 'node:fs/promises';
import { AgentRun } from '@copilot/shared';
import { buildApp, defaultDeps } from '../app.js';
import { parseConfig } from '../config.js';
import { openMemoryDb } from '../db/node.js';

const QUESTION = 'Which campaigns lost the most ROAS last week, and why?';
const provider = process.argv[2] ?? 'anthropic';
const OUT = new URL('../../../web/src/sample/run.json', import.meta.url);

const { db, close } = await openMemoryDb();
try {
  let done: Promise<unknown> = Promise.resolve();
  const app = buildApp({ ...defaultDeps({ config: parseConfig(process.env), db }), background: (work) => (done = work) });
  const res = await app.request('/runs', { method: 'POST', body: JSON.stringify({ question: QUESTION, provider }) });
  if (res.status !== 202) throw new Error(await res.text());
  const { runId } = (await res.json()) as { runId: string };
  await done;
  const run = AgentRun.parse(await (await app.request(`/runs/${runId}`)).json());
  if (run.status !== 'completed') throw new Error(`Run ended as ${run.status}: ${run.error}`);
  // Provider replay blobs are large, meaningless to a reader and never shown in the UI.
  const steps = run.steps.map((s) => {
    if (s.type !== 'llm_call') return s;
    const { providerState: _p, raw: _r, ...output } = s.output as Record<string, unknown>;
    return { ...s, output };
  });
  // The scripted provider reports placeholder token counts; no model was called, so it cost nothing.
  const free = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
  const sample =
    provider === 'fake'
      ? { ...run, totalInputTokens: 0, totalOutputTokens: 0, totalCostUsd: 0, steps: steps.map((s) => ({ ...s, ...free })) }
      : { ...run, steps };
  await writeFile(OUT, `${JSON.stringify(sample, null, 1)}\n`);
  console.log(`${run.steps.length} steps, $${run.totalCostUsd}, confidence ${run.finalAnswer?.confidence}`);
  console.log(JSON.stringify(run.finalAnswer, null, 1));
} finally {
  await close();
}
