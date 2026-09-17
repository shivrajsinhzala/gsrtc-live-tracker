/**
 * Turns a minified crash stack back into file and line.
 *
 * The client_errors table stores stacks from the shipped bundle, so a real fault arrives as
 * `Qk@https://tracker.shivrajsinh.in/:226:382` — two-letter names and one enormous line, which
 * says nothing about where it came from. The mutual recursion behind "Maximum call stack size
 * exceeded" sat unread for exactly that reason.
 *
 * `npm run build` now writes maps/bundle.js.map. It lives outside web/ and the bundle carries
 * no sourceMappingURL, so it is never served and the source is not published — it is only for
 * reading traces here. It matches whichever build is committed alongside it, so decode a trace
 * against the map from that release.
 *
 *   npm run symbolicate -- "Qk@https://tracker.shivrajsinh.in/bundle.js:226:382"
 *   pbpaste | npm run symbolicate
 */
import fs from 'node:fs';
import path from 'node:path';
import { SourceMap } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAP = path.join(ROOT, 'maps', 'bundle.js.map');

if (!fs.existsSync(MAP)) {
  console.error(`No map at ${MAP} — run \`npm run build\` first.`);
  process.exit(1);
}

const map = new SourceMap(JSON.parse(fs.readFileSync(MAP, 'utf8')));

const read = async () => {
  const args = process.argv.slice(2).join('\n').trim();
  if (args) return args;
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
};

const input = await read();
if (!input.trim()) {
  console.error('Paste a stack trace as an argument or on stdin.');
  process.exit(1);
}

// Both shapes appear in the table: Safari's `name@url:line:col` and V8's `at name (url:line:col)`.
const FRAME = /(?:at\s+)?([A-Za-z0-9_$.<>]+)?\s*\(?((?:https?:)?\/\/[^\s)]+?|[^\s(]+):(\d+):(\d+)\)?/g;

let found = 0;
for (const line of input.split('\n')) {
  FRAME.lastIndex = 0;
  const m = FRAME.exec(line);
  if (!m) { console.log(line); continue; }
  const [, name, url, ln, col] = m;
  const entry = map.findEntry(Number(ln) - 1, Number(col));
  if (entry?.originalSource) {
    found += 1;
    const src = entry.originalSource.replace(/^.*?web\/js\//, 'web/js/');
    const orig = entry.originalName ? ` ${entry.originalName}` : '';
    console.log(`  ${(name || '?').padEnd(14)} -> ${src}:${entry.originalLine + 1}:${entry.originalColumn + 1}${orig}`);
  } else {
    console.log(`  ${(name || '?').padEnd(14)} -> (no mapping) ${url}:${ln}:${col}`);
  }
}

if (!found) {
  console.error('\nNothing resolved. The map must come from the same build as the trace —');
  console.error('check the app_version on the crash row and use that release\'s map.');
  process.exit(2);
}
