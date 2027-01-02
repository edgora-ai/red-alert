// Phase 4 Behavioral Tests — True Offline PWA Precache, Cross-Game Platform-UI in Dune,
// Multi-Game Arena Client, AI Soft-Lock Fixes & Replay Doctrine Fidelity

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildDist } from '../scripts/build.mjs';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES } from '../src/config.js';
import { escortRanged } from '../src/sim/aiTactics.js';
import { attachReplayRecorder } from '../src/sim/replay.js';
import { ArenaClient } from '../src/net/arenaClient.js';

test('Phase 4.1: True Offline PWA sw.js precaches full JS/CSS/Packages/Audio runtime manifest & Dune ships platform-ui', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fw-p4-pwa-'));
  try {
    const raDir = path.join(tmp, 'ra');
    const raInfo = buildDist({ game: 'red-alert', dist: raDir, quiet: true });
    assert.ok(raInfo.totalBytes < 8 * 1024 * 1024, `dist exceeded 8MB: ${raInfo.totalBytes}`);
    const sw = fs.readFileSync(path.join(raDir, 'sw.js'), 'utf8');
    const m = sw.match(/const PRECACHE_ASSETS = (\[[\s\S]*?\]);/);
    assert.ok(m, 'sw.js must contain generated PRECACHE_ASSETS JSON array');
    const list = JSON.parse(m[1]);
    assert.ok(list.length > 300, `Expected >300 precached runtime files for full offline PWA, got ${list.length}`);
    assert.ok(list.includes('./src/main.js'), 'sw.js must precache src/main.js');
    assert.ok(list.includes('./css/battle.css'), 'sw.js must precache css/battle.css');
    assert.ok(list.includes('./packages/platform-ui/mobilePowerBar.js'), 'sw.js must precache platform-ui');
    assert.ok(list.includes('./packages/platform-ui/mobileModalStack.js'), 'sw.js must precache mobileModalStack');
    assert.equal(list.includes('./sw.js'), false, 'sw.js must not self-precache');

    // Dune standalone bundle includes reusable platform-ui while remaining <1.5MB & zero Red Alert files
    const duneDir = path.join(tmp, 'dune');
    const duneInfo = buildDist({ game: 'dune-rts', dist: duneDir, quiet: true });
    assert.ok(duneInfo.totalBytes < 1.5 * 1024 * 1024);
    assert.ok(fs.existsSync(path.join(duneDir, 'packages/platform-ui/mobilePowerBar.js')));
    assert.ok(fs.existsSync(path.join(duneDir, 'packages/platform-ui/mobileModalStack.js')));
    assert.equal(fs.existsSync(path.join(duneDir, 'src/sim')), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Phase 4.2: AI soft-lock fixes — sieged artillery repositions with frontline & jammed placing cancels cleanly', () => {
  const match = createMatch({ seed: 44101, map: 'plains', mode: GAME_MODES.classic });
  const w = match.world;
  const ai = match.commanders.find(c => c.side === 'enemy');
  assert.ok(ai, 'Expected enemy AI commander');

  // 1) Sieged MLRS stranded far from advancing melee frontline must undeploy and advance
  const mlrs = w.addUnit('enemy', 'mlrs', 80, 15);
  mlrs.sieged = true;
  mlrs.order = { type: 'hold' };
  const frontTank = w.addUnit('enemy', 'tyrant', 40, 50);
  frontTank.order = { type: 'attackmove', x: 20, y: 75 };
  ai.escortN = 0;
  escortRanged(ai);
  assert.equal(mlrs.sieged, false, 'Stranded sieged MLRS must undeploy instead of staying frozen forever');
  assert.equal(mlrs.order?.type, 'attackmove', 'Un-sieged MLRS must receive attackmove to escort frontline');

  // 2) Jammed building placement cancels after 5 failed attempts instead of freezing AI macro permanently
  w.sides.enemy.placing = 'factory';
  const origIssue = w.issueCommand.bind(w);
  let cancelCalled = false;
  w.issueCommand = (side, cmd) => {
    if (side === 'enemy' && cmd.type === 'placeNearBase') return false;
    if (side === 'enemy' && cmd.type === 'cancelPlace') {
      cancelCalled = true;
      w.sides.enemy.placing = null;
      return true;
    }
    return origIssue(side, cmd);
  };
  for (let i = 0; i < 6; i++) ai.macro();
  assert.equal(cancelCalled, true, 'AI macro must cancel jammed placing after repeated failures');
  assert.equal(w.sides.enemy.placing, null);
});

test('Phase 4.3: Replay preserves multi-seat doctrines & ArenaClient exposes listGames()', async () => {
  const match = createMatch({
    seed: 44102,
    map: 'standard',
    mode: GAME_MODES.classic,
    seats: [
      { role: 'human', faction: 'player', team: 1, difficulty: 'normal', color: 'player', spawn: 0, doctrine: 'prism_div' },
      { role: 'ai', faction: 'enemy', team: 2, difficulty: 'normal', color: 'enemy', spawn: 0, doctrine: 'iron_tide' },
    ],
  });
  const rec = attachReplayRecorder(match, { seed: 44102, map: 'standard', modeKey: 'classic' });
  assert.equal(rec.config.seats[0].doctrine, 'prism_div');
  assert.equal(rec.config.seats[1].doctrine, 'iron_tide');

  const client = new ArenaClient('http://127.0.0.1:8090');
  assert.equal(typeof client.listGames, 'function');
});
