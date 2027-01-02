#!/usr/bin/env node
// Unified Auto-Discovering Test Runner (Smoke + Unit/Regression + Kernel Acceptance + Engine Foundation)
// Eliminates manual 6KB file-list maintenance in package.json while guaranteeing new tests always execute.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Standalone, browser E2E, or minute-long manual benchmark scripts excluded from default `node --test` batch.
const MANUAL_OR_STANDALONE = new Set([
  'smoke.mjs',
  'engine-foundation.mjs',
  'benchmark.mjs',
  'operations.mjs',
  'pacing.mjs',
  'repro-p0.mjs',
  'rift-play.mjs',
  'skirmish-play.mjs',
]);

function isExcludedTestFile(name) {
  return MANUAL_OR_STANDALONE.has(name) || /^e2e-.*\.mjs$/.test(name);
}

function listFiles(relDir, filterFn) {
  const abs = path.join(ROOT_DIR, relDir);
  if (!fs.existsSync(abs)) return [];
  return fs.readdirSync(abs, { withFileTypes: true })
    .filter(e => e.isFile() && filterFn(e.name))
    .map(e => path.posix.join(relDir, e.name))
    .sort();
}

function runStep(label, args) {
  console.log(`\n▶ ${label}`);
  const res = spawnSync(process.execPath, args, { cwd: ROOT_DIR, stdio: 'inherit' });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

const unitFiles = listFiles('test', name => name.endsWith('.mjs') && !isExcludedTestFile(name));
const acceptanceFiles = [
  ...listFiles('src/tests/acceptance', name => name.endsWith('.test.mjs')),
  ...listFiles('server/tests/acceptance', name => name.endsWith('.test.mjs')),
  ...listFiles('packages/tests/acceptance', name => name.endsWith('.test.mjs')),
  ...listFiles('games/tests/acceptance', name => name.endsWith('.test.mjs')),
  ...listFiles('apps/tests/acceptance', name => name.endsWith('.test.mjs')),
];

const acceptanceOnly = process.argv.includes('--acceptance-only');
if (acceptanceOnly) {
  runStep(`Kernel Acceptance Suites (${acceptanceFiles.length} files)`, ['--test', ...acceptanceFiles]);
  process.exit(0);
}

runStep('Smoke Test (test/smoke.mjs)', ['test/smoke.mjs']);
runStep(
  `Unit, Regression & Kernel Acceptance Suites (${unitFiles.length} unit + ${acceptanceFiles.length} acceptance)`,
  ['--test', ...unitFiles, ...acceptanceFiles],
);
runStep('Engine Foundation Audit (test/engine-foundation.mjs)', ['test/engine-foundation.mjs']);
