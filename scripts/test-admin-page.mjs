/**
 * The admin dashboard is one inline script inside a template literal, so `node --check` sees a
 * string and validates nothing. Three separate refactors silently deleted helper functions that
 * were still being called — the page rendered a sidebar and an empty body, and only a browser
 * console said why.
 *
 * This parses the script out and checks it for real.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { adminPage, adminLogin } from '../server/admin-page.mjs';

const scriptOf = (html) => {
  const match = html.match(/<script nonce="[^"]*">([\s\S]*?)<\/script>/);
  return match ? match[1] : '';
};

test('the dashboard script parses', () => {
  const code = scriptOf(adminPage('test-nonce'));
  assert.doesNotThrow(() => new vm.Script(code), 'the inline script must be valid JavaScript');
});

/**
 * Blank out comments and the text inside string and template literals, keeping every character
 * position so nothing shifts. `${...}` interpolations are left alone — those are real code.
 *
 * Without this the scan below reads English prose in comments and the words inside SQL strings
 * as if they were function calls, and reports Commuters, Timeline, ROUND and forty others.
 */
function stripLiterals(src) {
  const out = src.split('');
  const n = src.length;
  const blank = (a, b) => { for (let k = a; k < b && k < n; k++) if (out[k] !== '\n') out[k] = ' '; };
  let i = 0;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') { let j = src.indexOf('\n', i); if (j < 0) j = n; blank(i, j); i = j; continue; }
    if (c === '/' && d === '*') { let j = src.indexOf('*/', i); j = j < 0 ? n : j + 2; blank(i, j); i = j; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c) { if (src[j] === '\\') j++; if (src[j] === '\n') break; j++; }
      blank(i + 1, j); i = j + 1; continue;
    }
    if (c === '`') {
      let j = i + 1;
      let depth = 0;
      while (j < n) {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === '$' && src[j + 1] === '{') { depth++; j += 2; continue; }
        if (depth > 0 && src[j] === '}') { depth--; j++; continue; }
        if (depth === 0 && src[j] === '`') break;
        if (depth === 0 && src[j] !== '\n') out[j] = ' ';
        j++;
      }
      i = j + 1; continue;
    }
    i++;
  }
  return out.join('');
}

const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'typeof', 'function',
  'await', 'new', 'do', 'else', 'case', 'delete', 'void', 'in', 'of', 'instanceof', 'throw',
  'yield', 'try', 'super', 'this', 'import', 'constructor', 'var', 'let', 'const', 'class', 'async']);

/** Real browser globals the dashboard may use. Short on purpose — see the tests below. */
const GLOBALS = new Set(['document', 'window', 'fetch', 'location', 'setInterval', 'setTimeout',
  'clearInterval', 'clearTimeout', 'navigator', 'localStorage', 'getComputedStyle',
  'requestAnimationFrame', 'matchMedia', 'history', 'L', 'Blob', 'alert', 'confirm', 'URL',
  'URLSearchParams', 'Math', 'JSON', 'Object', 'Array', 'String', 'Number', 'Boolean', 'Date',
  'Set', 'Map', 'Promise', 'Error', 'RegExp', 'Symbol', 'parseInt', 'parseFloat', 'isNaN',
  'isFinite', 'encodeURIComponent', 'decodeURIComponent', 'Intl', 'console', 'structuredClone',
  'queueMicrotask', 'ResizeObserver',
  // Both are needed to turn the base64url VAPID key into the BufferSource the Push API demands,
  // which the dashboard has to do inline: it is one script in one page and cannot import the
  // app's own copy of that conversion.
  'atob', 'btoa', 'Uint8Array', 'Notification']);

test('every function it calls is one it declares', () => {
  const code = scriptOf(adminPage('test-nonce'));
  const clean = stripLiterals(code);

  const declared = new Set();
  const add = (raw) => {
    const name = String(raw).trim().replace(/[{}[\]().]/g, '');
    if (name && !KEYWORDS.has(name)) declared.add(name);
  };
  for (const m of clean.matchAll(/\b(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g)) add(m[1]);
  for (const m of clean.matchAll(/\bfunction\s*\*?\s*[\w$]*\s*\(([^)]*)\)/g))
    for (const p of m[1].split(',')) add(p.split(/[=:\s]/)[0]);
  for (const m of clean.matchAll(/\(([^()]*)\)\s*=>/g))
    for (const p of m[1].split(',')) add(p.split(/[=:\s]/)[0]);
  for (const m of clean.matchAll(/(?:^|[^.\w$])([A-Za-z_$][\w$]*)\s*=>/g)) add(m[1]);
  for (const m of clean.matchAll(/\bcatch\s*\(\s*([A-Za-z_$][\w$]*)/g)) add(m[1]);
  for (const m of clean.matchAll(/(?:const|let|var)\s*\{([^}]*)\}/g))
    for (const p of m[1].split(',')) add(p.split(/[=:\s]/).pop());
  for (const m of clean.matchAll(/(?:const|let|var)\s*\[([^\]]*)\]/g))
    for (const p of m[1].split(',')) add(p.split(/[=\s]/)[0]);

  const calls = new Set();
  for (const m of clean.matchAll(/(?:^|[^.\w$])([A-Za-z_$][\w$]*)\s*\(/g))
    if (!KEYWORDS.has(m[1])) calls.add(m[1]);
  // Inline handler attributes live inside template literals, so they are blanked above and have
  // to be read from the raw source. A handler naming a function nobody declares is a dead
  // button that looks perfectly fine until somebody presses it.
  for (const m of code.matchAll(/\bon[a-z]+="([A-Za-z_$][\w$]*)\(/g))
    if (!KEYWORDS.has(m[1])) calls.add(m[1]);

  // line, funnel, journeys, pretty, hours, bars, table, card, kv, grid, wide, big, clockRows
  // and load were each deleted by a refactor at least once while their call sites stayed. They
  // used to be checked by name here, which only ever caught a repeat of the same three
  // incidents: when jsAttr was later added to this page and referenced from a view while being
  // declared in the server's scope instead of the script's, every test still passed, because
  // the list did not mention it. Nothing is listed by name now.
  const missing = [...calls].filter((c) => !declared.has(c) && !GLOBALS.has(c)).sort();
  assert.deepEqual(missing, [],
    `called by the dashboard but never declared: ${missing.join(', ')}`);

  // State the render depends on. The dashboard now supports explicit date ranges (Yesterday,
  // This Week, Last Week, a custom from/to) alongside fixed day-counts, so this is `rangeKey`/
  // `currentView` rather than the old bare `days`/`view`.
  for (const name of ['rangeKey', 'currentView']) {
    assert.ok(declared.has(name), `${name} is read by load() but never declared`);
  }
});

/**
 * The check above only protects names somebody remembered to list, which is the wrong way round
 * — it catches a repeat of the three failures we already had and nothing new. `jsAttr` was added
 * to this page and referenced from a view while being declared in the *server's* scope rather
 * than the script's, and every test here passed: the list did not mention it, so nothing looked.
 *
 * So run the thing. The script is executed with a Proxy for its global object, which answers to
 * any property with a stub — so nothing real happens (no network, no timers that outlive the
 * run) and, more usefully, no ReferenceError can mask the rest of the file. Every identifier
 * that falls through to that Proxy is one the script did not declare itself, and the list of
 * legitimate ones is short and stable. A helper that goes missing lands in it immediately.
 */
test('the dashboard runs without reaching for anything it has not declared', () => {
  const code = scriptOf(adminPage('test-nonce'));

  // Real browser globals the dashboard is entitled to use. Deliberately short: adding to this
  // is a decision, and a typo'd or deleted helper cannot hide behind it.
  const ALLOWED = new Set(['document', 'window', 'fetch', 'location', 'setInterval',
    'setTimeout', 'clearInterval', 'clearTimeout', 'navigator', 'localStorage',
    'getComputedStyle', 'requestAnimationFrame', 'matchMedia', 'history', 'L', 'Blob',
    'alert', 'confirm', 'URL', 'URLSearchParams', 'ResizeObserver', 'performance']);

  const reached = new Set();
  const stub = new Proxy(function () {}, {
    get: (t, p) => (p === Symbol.toPrimitive || p === 'then' ? undefined : stub),
    apply: () => stub,
    construct: () => stub,
    has: () => true,
  });

  // The genuine built-ins, so the script's own maths and JSON handling behave normally and it
  // gets far enough into its render to touch the helpers we care about.
  const builtins = {
    Math, JSON, Object, Array, String, Number, Boolean, Date, Set, Map, Promise, Error, RegExp,
    Symbol, parseInt, parseFloat, isNaN, isFinite, encodeURIComponent, decodeURIComponent,
    Intl, console: { log() {}, warn() {}, error() {} },
  };

  const sandbox = new Proxy({}, {
    has: () => true,
    set(target, prop, value) { target[prop] = value; return true; },
    get(target, prop) {
      if (typeof prop === 'symbol') return undefined;
      if (prop in builtins) return builtins[prop];
      if (Object.prototype.hasOwnProperty.call(target, prop)) return target[prop];
      reached.add(prop);
      return stub;
    },
  });

  assert.doesNotThrow(
    () => new vm.Script(code).runInNewContext(sandbox, { timeout: 5000 }),
    'the dashboard script threw while loading — the page would render an empty body',
  );

  const undeclared = [...reached].filter((n) => !ALLOWED.has(n)).sort();
  assert.deepEqual(undeclared, [],
    `called but never declared in the dashboard script: ${undeclared.join(', ')}`);
});

test('nothing is declared twice', () => {
  const code = scriptOf(adminPage('test-nonce'));
  const names = [...code.matchAll(/^(?:const|let|function|async function)\s+([A-Za-z_$][\w$]*)/gm)]
    .map((m) => m[1]);
  const seen = new Set();
  const dupes = names.filter((n) => (seen.has(n) ? true : (seen.add(n), false)));
  // A duplicate `const` is a SyntaxError that kills the whole script at parse time, and the
  // page then renders its shell with an empty body — which looks like a data problem, not a
  // code one. That cost real debugging once already.
  assert.deepEqual(dupes, [], `declared more than once: ${dupes.join(', ')}`);
});

test('the login page carries its nonce', () => {
  const html = adminLogin('test-nonce', '');
  assert.match(html, /<style nonce="test-nonce">/);
  assert.match(html, /<script nonce="test-nonce">/);
  assert.doesNotThrow(() => new vm.Script(scriptOf(html)));
});
