import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { D1Database } from '@cloudflare/workers-types';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { createDb } from './client.js';
import { seedStatements } from './seed/seed.js';

const MIGRATIONS_DIR = fileURLToPath(new URL('./migrations/', import.meta.url));

/**
 * A throwaway in-memory D1 for Node processes (tests, evals, the tool CLI), migrated and seeded.
 * It is the same engine Cloudflare runs, so SQL that passes here behaves the same in production.
 */
export async function openMemoryDb() {
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: 'export default { fetch: () => new Response(null, { status: 404 }) }',
    d1Databases: ['DB'],
  }));
  const d1 = (await mf.getD1Database('DB')) as unknown as D1Database;
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
  const migrations = (await Promise.all(files.map((f) => readFile(MIGRATIONS_DIR + f, 'utf8')))).flatMap((s) => s.split('--> statement-breakpoint'));
  await d1.batch([...migrations, ...seedStatements()].map((s) => d1.prepare(s)));
  return { d1, db: createDb(d1), close: () => mf.dispose() };
}
