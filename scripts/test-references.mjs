import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const JS_DIR = path.join(ROOT, 'web', 'js');
const SERVER_DIR = path.join(ROOT, 'server');

const AMBIENT = new Set([
  'window', 'document', 'navigator', 'location', 'history', 'localStorage', 'sessionStorage',
  'Math', 'Number', 'Date', 'String', 'Array', 'Object', 'Boolean', 'Promise', 'Set', 'Map',
  'JSON', 'URL', 'URLSearchParams', 'requestAnimationFrame', 'cancelAnimationFrame', 'clearTimeout',
  'setTimeout', 'clearInterval', 'setInterval', 'matchMedia', 'performance', 'console', 'L',
  'Event', 'CustomEvent', 'crypto', 'atob', 'btoa', 'encodeURIComponent', 'decodeURIComponent',
  'encodeURI', 'decodeURI', 'parseInt', 'parseFloat', 'isFinite', 'isNaN', 'caches', 'fetch',
  'getComputedStyle', 'alert', 'confirm', 'prompt', 'structuredClone', 'queueMicrotask',
  'reportError', 'screen', 'indexedDB', 'Notification', 'MutationObserver',
  'Error', 'TypeError', 'RangeError', 'SyntaxError', 'RegExp', 'Symbol', 'BigInt', 'Intl',
  'WeakMap', 'WeakSet', 'Proxy', 'Reflect', 'ArrayBuffer', 'Uint8Array', 'DataView',
  'Response', 'Request', 'Headers', 'Blob', 'FormData', 'AbortController', 'AbortSignal',
  'TextEncoder', 'TextDecoder', 'Image', 'FileReader', 'ResizeObserver', 'IntersectionObserver',
  'CSS', 'DOMParser', 'XMLHttpRequest', 'WebSocket', 'globalThis', 'undefined', 'NaN', 'Infinity',
  // Node, for the server modules below.
  'process', 'Buffer', 'setImmediate', 'clearImmediate', 'require', '__dirname', '__filename',
  'customElements', 'HTMLElement', 'Element', 'Node', 'AudioContext', 'webkitAudioContext',
]);

/*
 * The server is checked too, and that is the point of it.
 *
 * This suite only ever read web/js. The ReferenceError that shipped in 2.7.54 — `key` used in
 * GET /api/trip without being declared, so every request returned an empty array — was in
 * server/proxy.mjs, the half nothing looked at. `tsc` does not cover it either: tsconfig's
 * include is src/**\/*.ts and scripts/**\/*.ts, and src/ is the non-shipping experiment folder.
 */
const targets = [
  ...fs.readdirSync(JS_DIR).filter((f) => f.endsWith('.js')).map((f) => ({ file: f, dir: JS_DIR })),
  ...fs.readdirSync(SERVER_DIR).filter((f) => f.endsWith('.mjs')).map((f) => ({ file: f, dir: SERVER_DIR })),
];

for (const { file, dir } of targets) {
  test(`${file} calls and assigns only declared identifiers`, () => {
    const src = fs.readFileSync(path.join(dir, file), 'utf8');
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true);

    const declared = new Set(AMBIENT);

    function collectDecls(node) {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) declared.add(node.name.text);
      if (ts.isFunctionDeclaration(node) && node.name) declared.add(node.name.text);
      // Classes declare a binding, and a named function expression binds its own name inside
      // itself — `setTimeout(function tryShow() { ... tryShow ... })` is the pattern here.
      if (ts.isClassDeclaration(node) && node.name) declared.add(node.name.text);
      if (ts.isClassExpression(node) && node.name) declared.add(node.name.text);
      if (ts.isFunctionExpression(node) && node.name) declared.add(node.name.text);
      if (ts.isImportSpecifier(node)) declared.add(node.name.text);
      if (ts.isImportClause(node) && node.name) declared.add(node.name.text);
      if (ts.isNamespaceImport(node)) declared.add(node.name.text);
      if (ts.isParameter(node) && ts.isIdentifier(node.name)) declared.add(node.name.text);
      if (ts.isBindingElement(node) && ts.isIdentifier(node.name)) declared.add(node.name.text);
      if (ts.isCatchClause(node) && node.variableDeclaration && ts.isIdentifier(node.variableDeclaration.name)) {
        declared.add(node.variableDeclaration.name.text);
      }
      ts.forEachChild(node, collectDecls);
    }
    collectDecls(sf);

    const missingCalls = [];
    const missingAssignments = [];

    function checkUsage(node) {
      // Bare function call: name(...)
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const name = node.expression.text;
        if (!declared.has(name)) missingCalls.push(name);
      }
      // Bare assignment: name = ...
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        if (ts.isIdentifier(node.left)) {
          const name = node.left.text;
          if (!declared.has(name)) missingAssignments.push(name);
        }
      }
      ts.forEachChild(node, checkUsage);
    }
    checkUsage(sf);


    assert.deepEqual(
      [...new Set(missingCalls)].sort(), [],
      `${file} calls undeclared identifiers.`,
    );

    assert.deepEqual(
      [...new Set(missingAssignments)].sort(), [],
      `${file} assigns to undeclared identifiers.`,
    );
  });
}
