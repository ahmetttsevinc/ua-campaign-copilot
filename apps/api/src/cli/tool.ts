// Dev helper: run one tool exactly as the agent would and print the result.
//   pnpm tool compare_campaign_periods '{"before":{"from":"2026-10-19","to":"2026-10-25"},"after":{"from":"2026-10-26","to":"2026-11-01"},"limit":3}'
// It works on its own freshly seeded in-memory database, so no server needs to be running.
import { defaultDeps } from '../app.js';
import { parseConfig } from '../config.js';
import { openMemoryDb } from '../db/node.js';
import { runTool, TOOLS } from '../tools/index.js';

const [name, json = '{}'] = process.argv.slice(2);
if (!name) {
  console.error(`Usage: pnpm tool <name> '<json input>'\nTools: ${TOOLS.map((t) => t.name).join(', ')}`);
  process.exit(1);
}
const config = parseConfig(process.env);
const { db, close } = await openMemoryDb();
const { fraud, attribution } = defaultDeps({ config, db });
try {
  const result = await runTool(
    name,
    JSON.parse(json) as unknown,
    { db, fraud, attribution },
    config.TOOL_TIMEOUT_MS,
  );
  console.log(JSON.stringify(result, null, 2));
} finally {
  await close();
}
