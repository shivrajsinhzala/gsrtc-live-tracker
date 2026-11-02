import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('index.html viewport meta and map preconnections', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
  assert.ok(
    indexHtml.includes('maximum-scale=1.0') && indexHtml.includes('user-scalable=no'),
    'index.html viewport meta must include maximum-scale=1.0 and user-scalable=no'
  );
  assert.ok(
    indexHtml.includes('rel="preconnect" href="https://mt1.google.com"'),
    'index.html has preconnect to mt1.google.com'
  );
});

test('styles.css touch-action, overscroll-behavior, and touch-callout lockdown', () => {
  const stylesCss = fs.readFileSync(path.join(ROOT, 'web/styles.css'), 'utf8');

  assert.ok(
    stylesCss.includes('touch-action: manipulation'),
    'styles.css must have touch-action: manipulation on root/body'
  );

  assert.ok(
    stylesCss.includes('touch-action: none !important') &&
    stylesCss.includes('overscroll-behavior: none !important'),
    'styles.css must isolate map and leaflet containers with touch-action: none !important'
  );

  assert.ok(
    stylesCss.includes('-webkit-touch-callout: none !important'),
    'styles.css must lockdown iOS magnifying glass touch-callout'
  );
});

test('map.js tileOptions and touch containment', () => {
  const mapJs = fs.readFileSync(path.join(ROOT, 'web/js/map.js'), 'utf8');

  assert.ok(
    mapJs.includes('updateWhenIdle: false'),
    'map.js must set updateWhenIdle: false for instant tile rendering during drag'
  );

  assert.ok(
    mapJs.includes('updateWhenZooming: true'),
    'map.js must set updateWhenZooming: true'
  );

  assert.ok(
    mapJs.includes("mapEl.addEventListener('touchmove'"),
    'map.js must contain touchmove on mapEl to prevent page scroll chaining'
  );
});

test('app.js iOS gesture lockdown', () => {
  const appJs = fs.readFileSync(path.join(ROOT, 'web/js/app.js'), 'utf8');
  assert.ok(
    appJs.includes('initGestureLockdown') && appJs.includes('gesturestart'),
    'app.js must include initGestureLockdown with gesturestart prevention'
  );
});

test('shield.js text selection boundary', () => {
  const shieldJs = fs.readFileSync(path.join(ROOT, 'web/js/shield.js'), 'utf8');
  assert.ok(
    !shieldJs.includes('.plate') && shieldJs.includes('isContentEditable'),
    'shield.js must strictly permit selection ONLY on form inputs, not plates'
  );
});
