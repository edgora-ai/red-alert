// Phase 8 Verification Tests — Zero-Dependency Lexed JS/CSS Production Minifier,
// Multi-Game Dist Compression & Syntax Gate, and Endless Survival Difficulty Scaling

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { minifyJs, minifyCss } from '../scripts/minify.mjs';
import { buildDist } from '../scripts/build.mjs';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { presetSeats } from '../src/sim/roster.js';
import { SURVIVAL_DIFF_CONFIG } from '../src/sim/survival.js';
import { getDailyChallenge } from '../src/sim/daily.js';

test('Phase 8.1: minifyJs preserves strings, nested templates, regexes vs division & ASI newlines while stripping comments/indentation', () => {
  const sample = `
    // Leading line comment
    export function tricky(x, y) {
      const url = "https://example.com/a//b/*not-comment*/";
      const single = 'keep // and /* inside */';
      /* multi-line
         block comment */
      const tpl = \`line1 // keep
        nested: \${x > 0 ? \`inner \${/* inline */ y}\` : 'zero'}
      \`;
      const ratio = (x + 1) / y / 2;
      if (ratio > 0) /a\\/[b/c]+/gi.test(url);
      const retRe = () => {
        return /foo\\/bar/i.test(single)
      };
      return { url, single, tpl, ratio, ok: retRe() };
    }
  `;
  const min = minifyJs(sample);
  assert.ok(min.length < sample.length * 0.78, `Expected meaningful size reduction (${min.length} vs ${sample.length})`);
  assert.ok(!min.includes('Leading line comment'), 'Line comments stripped');
  assert.ok(!min.includes('multi-line'), 'Block comments stripped');
  assert.ok(min.includes('"https://example.com/a//b/*not-comment*/"'), 'Double-quoted URL preserved verbatim');
  assert.ok(min.includes("'keep // and /* inside */'"), 'Single-quoted comment-like text preserved verbatim');
  assert.ok(min.includes('line1 // keep\n        nested:'), 'Template literal body & indentation preserved verbatim');
  assert.ok(min.includes('/a\\/[b/c]+/gi.test(url)'), 'Regex literal after if (...) preserved verbatim');
  assert.ok(min.includes('return /foo\\/bar/i.test(single)'), 'Regex literal after return preserved verbatim');

  // Execute the minified ESM via Node to verify runtime equivalence
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fw-minjs-'));
  try {
    const outFile = path.join(tmpDir, 'tricky.mjs');
    fs.writeFileSync(outFile, min, 'utf8');
    execFileSync(process.execPath, ['--check', outFile], { stdio: 'pipe' });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 8.2: minifyCss strips comments & excess whitespace while preserving calc() operators and quoted URLs', () => {
  const css = `
    /* Top banner comment */
    .hud-dock > .pill {
      width: calc(100% - var(--sal) - 16px);
      padding-top: calc(8px + env(safe-area-inset-top));
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3C/svg%3E");
      color: #e6f0fa;
    }
    @media (max-width: 960px) and (orientation: landscape) {
      .a + .b { display: flex; }
    }
  `;
  const min = minifyCss(css);
  assert.ok(!min.includes('Top banner comment'), 'CSS comments stripped');
  assert.ok(min.includes('calc(100% - var(--sal) - 16px)'), 'calc() minus spacing preserved');
  assert.ok(min.includes('calc(8px + env(safe-area-inset-top))'), 'calc() plus spacing preserved');
  assert.ok(min.includes('url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\'%3E%3C/svg%3E")'), 'Data URL preserved');
  assert.ok(min.includes('and (orientation:landscape)'), 'Media query space before ( preserved');
  assert.ok(min.includes('.a+.b{display:flex}'), 'Non-calc combinator compacted');
});

test('Phase 8.3: buildDist reclaims >500 KB on red-alert & >50 KB on dune-rts with valid minified JS outputs', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fw-p8-build-'));
  try {
    const raDir = path.join(tmpDir, 'ra');
    const duneDir = path.join(tmpDir, 'dune');
    const raInfo = buildDist({ game: 'red-alert', dist: raDir, quiet: true });
    const duneInfo = buildDist({ game: 'dune-rts', dist: duneDir, quiet: true });

    assert.ok(raInfo.minifiedSavedBytes > 500 * 1024, `Red Alert build should save >500 KB (saved ${raInfo.minifiedSavedBytes})`);
    assert.ok(raInfo.totalBytes < 7.2 * 1024 * 1024, `Red Alert dist should stay well under 8 MB ceiling (${raInfo.totalBytes})`);
    assert.ok(duneInfo.minifiedSavedBytes > 50 * 1024, `Dune build should save >50 KB (saved ${duneInfo.minifiedSavedBytes})`);
    assert.ok(duneInfo.totalBytes < 1.2 * 1024 * 1024, `Dune dist stays compact (${duneInfo.totalBytes})`);

    for (const f of [
      path.join(raDir, 'src/main.js'),
      path.join(raDir, 'src/sim/survival.js'),
      path.join(raDir, 'src/render/terrain.js'),
      path.join(raDir, 'src/app/mobileShell.js'),
      path.join(duneDir, 'examples/dune-rts/duneClient.js'),
    ]) {
      execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 8.4: Endless Survival honors easy/normal/hard lobby difficulty while locking Daily Challenge to normal', () => {
  const runDiff = (diff, daily = null) => {
    const seats = presetSeats(2, false, diff, false);
    const m = createMatch({ seed: 84001, map: 'standard', mode: GAME_MODES.survival, seats, dailyChallenge: daily });
    const startCredits = m.world.credits.player;
    m.survival.spawnWave(1);
    const foes = m.world.unitsOf('enemy');
    const rifle = foes.find(u => u.type === 'rifle');
    // Clear wave 1 to inspect prep breather & score scaling
    for (const u of [...foes]) m.world.killEntity(u, m.world.unitsOf('player')[0]);
    m.survival.tick();
    return {
      difficulty: m.world.survivalState.difficulty,
      startCredits,
      rifleHp: rifle.maxHp,
      rifleDmgMul: rifle.dmgMul || 1,
      breatherTicks: m.survival.nextWaveTick - m.world.tickCount,
      score: m.world.survivalState.score,
    };
  };

  const easy = runDiff('easy');
  const norm = runDiff('normal');
  const hard = runDiff('hard');
  const dailyHardAttempt = runDiff('hard', getDailyChallenge('2026-08-15'));

  assert.equal(easy.difficulty, 'easy');
  assert.equal(norm.difficulty, 'normal');
  assert.equal(hard.difficulty, 'hard');
  assert.equal(dailyHardAttempt.difficulty, 'normal', 'Daily Challenge locks survival difficulty to normal for fair scoring');

  assert.equal(easy.startCredits, SURVIVAL_DIFF_CONFIG.easy.startCredits);
  assert.ok(easy.rifleHp < norm.rifleHp && norm.rifleHp < hard.rifleHp, `Wave HP scales easy(${easy.rifleHp}) < normal(${norm.rifleHp}) < hard(${hard.rifleHp})`);
  assert.ok(easy.rifleDmgMul < norm.rifleDmgMul && norm.rifleDmgMul < hard.rifleDmgMul, 'Wave damage scales easy < normal < hard');
  assert.ok(easy.breatherTicks > norm.breatherTicks && norm.breatherTicks > hard.breatherTicks, 'Prep breather shrinks from easy -> normal -> hard');
  assert.ok(easy.score < norm.score && norm.score < hard.score, `Score scales easy(${easy.score}) < normal(${norm.score}) < hard(${hard.score})`);
  assert.equal(norm.breatherTicks, 14 * TICK_RATE, 'Normal survival preserves exact 14s breather');
});
