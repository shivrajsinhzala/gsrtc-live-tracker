/**
 * Fails the build on an identifier that does not resolve — the fault that reached production.
 *
 * 2.7.54 shipped `GET /api/trip` reading a `key` that was never declared, so every request
 * threw a ReferenceError and answered with an empty array. Nothing caught it: `node --check`
 * only parses, and tsconfig.json's `include` is `src/**\/*.ts` plus `scripts/**\/*.ts` — `src/`
 * being the non-shipping experiment folder — so `tsc --noEmit` type-checks none of the code
 * that actually runs.
 *
 * test-references.mjs catches undeclared calls and assignments, but it collects declarations
 * per *file* rather than per *scope*, so a `key` declared in some other function in the same
 * file satisfies it. Verified: re-introducing the exact 2.7.54 fault, that suite stayed green.
 * TypeScript's checker is scope-aware and reports it precisely, so this asks the checker and
 * reports only TS2304/TS2552 — "cannot find name". Everything else `checkJs` says about
 * untyped JS (280-odd complaints about loose property access) is noise for this purpose and is
 * deliberately ignored.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TSC = path.join(ROOT, 'node_modules', '.bin', 'tsc');

/** Globals that genuinely exist at runtime but have no declaration TypeScript can see. */
const AMBIENT = ['L'];   // Leaflet, vendored as a classic script in index.html

const config = {
  compilerOptions: {
    target: 'ES2022',
    lib: ['ES2022', 'DOM', 'DOM.Iterable'],
    module: 'ESNext',
    moduleResolution: 'bundler',
    types: ['node'],
    typeRoots: [path.join(ROOT, 'node_modules', '@types')],
    allowJs: true,
    checkJs: true,
    noEmit: true,
    strict: false,
    noImplicitAny: false,
    skipLibCheck: true,
  },
  include: [
    path.join(ROOT, 'server', '**', '*.mjs'),
    path.join(ROOT, 'web', 'js', '**', '*.js'),
  ],
};

const tmp = path.join(ROOT, 'node_modules', '.cache-undefined-check.json');
fs.mkdirSync(path.dirname(tmp), { recursive: true });
fs.writeFileSync(tmp, JSON.stringify(config));

const res = spawnSync(TSC, ['-p', tmp], { cwd: ROOT, encoding: 'utf8' });
fs.rmSync(tmp, { force: true });

const ambient = new RegExp(`Cannot find name '(${AMBIENT.join('|')})'`);
const undefined_ = `${res.stdout || ''}${res.stderr || ''}`
  .split('\n')
  .filter((l) => /error TS(2304|2552)/.test(l))
  .filter((l) => !ambient.test(l));

if (undefined_.length) {
  console.error(`\nUndefined identifiers (${undefined_.length}) — these throw at runtime:\n`);
  for (const line of undefined_) console.error(`  ${line.replace(`${ROOT}/`, '')}`);
  console.error('');
  process.exit(1);
}

console.log(`✓ No undefined identifiers in server/ or web/js/`);
