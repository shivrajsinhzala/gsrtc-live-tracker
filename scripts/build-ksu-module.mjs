#!/usr/bin/env node
/**
 * Packages the KernelSU module into a flashable zip file.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MODULE_SRC = path.join(PROJECT_ROOT, 'kernelsu-module');
const OUT_DIR = path.join(PROJECT_ROOT, 'dist');
const ZIP_FILE = path.join(OUT_DIR, 'st-token-bridge.zip');

if (!fs.existsSync(OUT_DIR)) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
}

console.log('Packaging KernelSU module...');
if (fs.existsSync(ZIP_FILE)) {
  fs.unlinkSync(ZIP_FILE);
}

// Ensure zip command is available and package module
execSync(`cd "${MODULE_SRC}" && zip -r "${ZIP_FILE}" *`, { stdio: 'inherit' });

console.log(`\n✓ Flashable module created: ${ZIP_FILE}`);
console.log('You can flash this zip file in KernelSU Manager or Magisk app.');
