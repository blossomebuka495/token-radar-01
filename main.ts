// Token-radar entry: reads the sealed snapshot, writes the ranked board, the dashboard's data and the dossier.
// Standard library plus the vendored make.fun dossier builder. Run from the repo root:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  return fallback;
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
mkdirSync(out, { recursive: true });

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const rows = buildRadar(snapshot);
const issue = boardIssue(rows, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: board fails its own check: ${issue}\n`);
  process.exit(1);
}

writeFileSync(join(out, 'board.json'), JSON.stringify({ as_of: snapshot.as_of, source: snapshot.source, rows }, null, 2) + '\n');

/** The page's data, written beside it. */
mkdirSync(join(out, 'dashboard'), { recursive: true });
writeFileSync(join(out, 'data.js'), dataScript(rows, snapshot));

/** Copy the dashboard and screenshots the repo ships. */
function copyTree(from: string, to: string): void {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const src = join(from, name);
    const dst = join(to, name);
    if (statSync(src).isDirectory()) copyTree(src, dst);
    else copyFileSync(src, dst);
  }
}
copyTree(join(here, 'dashboard'), join(out, 'dashboard'));
copyTree(join(here, 'screenshots'), join(out, 'screenshots'));

const dossier = buildDossier(out, { text_max_bytes: 65_536 });
writeFileSync(join(out, 'dossier.json'), dossier);

process.stdout.write(`token radar: ${rows.length} rows, watchlist ${snapshot.watchlist.length} covered, written to ${out}\n`);
