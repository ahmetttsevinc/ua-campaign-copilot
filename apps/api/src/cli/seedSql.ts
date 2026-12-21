// Writes the dataset as a .sql file for `wrangler d1 execute` (see db:seed in package.json).
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { seedStatements } from '../db/seed/seed.js';

const file = process.argv[2];
if (!file) throw new Error('Usage: seedSql.ts <output file>');
await mkdir(path.dirname(file), { recursive: true });
await writeFile(file, `${seedStatements().join(';\n')};\n`);
console.log(`Wrote ${file}`);
