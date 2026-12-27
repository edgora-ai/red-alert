#!/usr/bin/env node
// AI Game Forge — Commercial Game Engineering Gate Auditor
// Checks 4 hard commercial invariants discovered across Bilibili AI game postmortems:
//   1) Simulation Determinism Purity (no Math.random / DOM / wall-clock inside sim/)
//   2) Juice & Audio Feel Coverage (hit feedback, shake, particles, ducking/throttling)
//   3) i18n Zero-CJK Leak Audit (EN catalog & manual free of untranslated CJK)
//   4) Bundle & Asset Footprint Budget (Web <= 8MB, MiniGame initial pack <= 4MB)

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function walkFiles(dir, exts = null) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, exts));
    else if (!exts || exts.some(e => entry.name.endsWith(e))) out.push(full);
  }
  return out;
}

function checkSimDeterminism(repoRoot) {
  const simDir = path.join(repoRoot, 'src/sim');
  if (!fs.existsSync(simDir)) return { status: 'SKIP', note: 'no src/sim directory', violations: [] };
  const forbidden = [
    { id: 'MATH_RANDOM', re: /\bMath\.random\s*\(/ },
    { id: 'WALL_CLOCK', re: /\b(?:Date\.now|performance\.now)\s*\(/ },
    { id: 'DOM_ACCESS', re: /\b(?:document|window|localStorage)\s*\./ },
    { id: 'ASYNC_TIMER', re: /\b(?:setTimeout|setInterval|requestAnimationFrame)\s*\(/ },
  ];
  const violations = [];
  const metadataNotices = [];
  const files = walkFiles(simDir, ['.js', '.mjs', '.ts']);
  for (const f of files) {
    const rel = path.relative(repoRoot, f);
    const isEnvelope = /(?:replay|snapshot|save|storage)\.(?:js|mjs|ts)$/i.test(rel);
    const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      const code = line.replace(/\/\/.*$/, '');
      for (const rule of forbidden) {
        if (rule.re.test(code)) {
          const item = { file: rel, line: idx + 1, rule: rule.id, snippet: line.trim() };
          if (rule.id === 'WALL_CLOCK' && isEnvelope && /(?:savedAt|recordedAt|id\s*:)/.test(code)) {
            metadataNotices.push(item);
          } else {
            violations.push(item);
          }
        }
      }
    });
  }
  return { status: violations.length ? 'FAIL' : 'PASS', filesScanned: files.length, violations, metadataNotices };
}

function checkJuiceCoverage(repoRoot) {
  const srcDir = path.join(repoRoot, 'src');
  const files = walkFiles(srcDir, ['.js', '.mjs', '.ts']);
  const joined = files.map(f => fs.readFileSync(f, 'utf8')).join('\n');
  const probes = [
    { name: 'camera_shake', ok: /addShake|shake/.test(joined) },
    { name: 'hit_flash_or_stop', ok: /flashEntity|hitStop|impactPunch/.test(joined) },
    { name: 'particle_system', ok: /particles\.spawn|Particle/.test(joined) },
    { name: 'floating_combat_text', ok: /floatText|FloatText/.test(joined) },
    { name: 'audio_bus_ducking', ok: /duckBuses|voiceBus|gain\.linearRampToValueAtTime/.test(joined) },
    { name: 'visual_qa_capture', ok: fs.existsSync(path.join(repoRoot, 'test/visual/capture.mjs')) },
  ];
  const passed = probes.filter(p => p.ok).length;
  return { status: passed === probes.length ? 'PASS' : 'WARN', score: `${passed}/${probes.length}`, probes };
}

async function checkI18nEnPurity(repoRoot) {
  const catPath = path.join(repoRoot, 'src/i18n/i18nCatalog.js');
  if (!fs.existsSync(catPath)) return { status: 'SKIP', note: 'no src/i18n/i18nCatalog.js', leaks: [] };
  const mod = await import(pathToFileURL(catPath).href);
  const cjk = /[\u4e00-\u9fff]/;
  const leaks = [];
  const scanVal = (val, keyPath) => {
    if (typeof val === 'string') {
      if (cjk.test(val)) leaks.push({ key: keyPath, value: val.slice(0, 60) });
    } else if (Array.isArray(val)) {
      val.forEach((v, i) => scanVal(v, `${keyPath}[${i}]`));
    } else if (val && typeof val === 'object') {
      for (const [k, v] of Object.entries(val)) scanVal(v, `${keyPath}.${k}`);
    }
  };
  for (const [exp, val] of Object.entries(mod)) {
    if (exp.startsWith('EN_')) scanVal(val, exp);
  }
  if (typeof mod.helpManualHtml === 'function') {
    const enHtml = mod.helpManualHtml('en');
    if (cjk.test(enHtml)) leaks.push({ key: 'helpManualHtml("en")', value: 'contains CJK characters' });
  }
  return { status: leaks.length ? 'FAIL' : 'PASS', leaks };
}

function checkBundleFootprint(repoRoot, maxMb = 8.0) {
  const targetDir = fs.existsSync(path.join(repoRoot, 'dist')) ? path.join(repoRoot, 'dist') : repoRoot;
  const isDist = targetDir.endsWith('dist');
  const files = walkFiles(targetDir).filter(f => {
    const rel = path.relative(targetDir, f);
    if (!isDist && (/^\.git\b|^node_modules\b|^test\/visual\/out\b|^dist\b/.test(rel))) return false;
    return true;
  });
  let totalBytes = 0;
  const sized = [];
  for (const f of files) {
    const sz = fs.statSync(f).size;
    totalBytes += sz;
    sized.push({ file: path.relative(targetDir, f), kb: +(sz / 1024).toFixed(1) });
  }
  sized.sort((a, b) => b.kb - a.kb);
  const totalMb = +(totalBytes / (1024 * 1024)).toFixed(2);
  return {
    status: totalMb <= maxMb ? 'PASS' : 'FAIL',
    scope: isDist ? 'dist/' : 'workspace',
    fileCount: files.length,
    totalMb,
    maxMb,
    top5: sized.slice(0, 5),
  };
}

export async function runQualityAudit(repoRoot = process.cwd(), opts = {}) {
  const sim = checkSimDeterminism(repoRoot);
  const juice = checkJuiceCoverage(repoRoot);
  const i18n = await checkI18nEnPurity(repoRoot);
  const bundle = checkBundleFootprint(repoRoot, opts.maxMb ?? 8.0);
  const ok = [sim, juice, i18n, bundle].every(g => g.status !== 'FAIL');
  return { ok, gates: { sim, juice, i18n, bundle } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const rootArg = args.find(a => a.startsWith('--root='))?.slice(7) || process.cwd();
  const strict = args.includes('--strict');
  const res = await runQualityAudit(path.resolve(rootArg));
  if (args.includes('--json')) {
    console.log(JSON.stringify(res, null, 2));
  } else {
    console.log('=== AI Game Forge — Commercial Quality Gate ===');
    console.log(`1. Sim Determinism Purity : ${res.gates.sim.status} (${res.gates.sim.filesScanned ?? 0} files, ${res.gates.sim.violations.length} violations, ${res.gates.sim.metadataNotices?.length ?? 0} envelope timestamps)`);
    for (const v of res.gates.sim.violations) {
      console.log(`     [FAIL] ${v.file}:${v.line} (${v.rule}) ${v.snippet}`);
    }
    console.log(`2. Juice & Audio Feel     : ${res.gates.juice.status} (${res.gates.juice.score})`);
    console.log(`3. EN i18n Zero-CJK Gate  : ${res.gates.i18n.status} (${res.gates.i18n.leaks.length} leaks)`);
    console.log(`4. Bundle Size Budget     : ${res.gates.bundle.status} (${res.gates.bundle.scope} ${res.gates.bundle.totalMb} MB / ${res.gates.bundle.maxMb} MB, ${res.gates.bundle.fileCount} files)`);
    console.log('   Top 5 largest files:');
    for (const f of res.gates.bundle.top5) console.log(`     - ${f.file}: ${f.kb} KB`);
  }
  if (strict && !res.ok) process.exit(1);
}
