// Phase 17 Verification:
// 1. P0 Crash Fix: Snapshot serialize/deserialize preserves world.lastStandUsed & world._endgameSwept as genuine Sets
//    (and legacy boolean/plain-object snapshots never crash maybeTriggerLastStand or tickEndgameSweep!)
// 2. saveController blocks local quick-save & quick-load during online Arena matches (isArena === true)
// 3. arenaHudRenderer MVP banner renders real seat agentName / true faction (never hardcoded seat === 'player')

import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { maybeTriggerLastStand } from '../src/sim/rewards.js';
import { tickEndgameSweep } from '../src/sim/battleObjectives.js';
import { createSaveController } from '../src/app/saveController.js';
import { renderArenaPowerBar } from '../src/app/arenaHudRenderer.js';

test('Phase 17.1: Snapshot preserves lastStandUsed & _endgameSwept as Sets (zero post-reload crashes & legacy-safe)', () => {
  const m = createMatch({ seed: 17101, map: 'plains', mode: GAME_MODES.classic });
  const w = m.world;
  w.lastStandUsed = new Set(['player']);
  w._endgameSwept = new Set(['enemy']);
  w.announcedFly = new Set([99]);

  const snap = serializeMatch(m);
  assert.deepEqual(snap.lastStandUsed, ['player'], 'lastStandUsed serialized as array');
  assert.deepEqual(snap._endgameSwept, ['enemy'], '_endgameSwept serialized as array');
  assert.deepEqual(snap.announcedFly, [99], 'announcedFly serialized as array');

  const restored = deserializeMatch(snap);
  const rw = restored.match.world;
  assert.ok(rw.lastStandUsed instanceof Set && rw.lastStandUsed.has('player'), 'lastStandUsed restored as Set');
  assert.ok(rw._endgameSwept instanceof Set && rw._endgameSwept.has('enemy'), '_endgameSwept restored as Set');
  assert.ok(rw.announcedFly instanceof Set && rw.announcedFly.has(99), 'announcedFly restored as Set');

  // Calling maybeTriggerLastStand & tickEndgameSweep after reload must NOT throw TypeError!
  const pYard = rw.buildingsOf('player').find(b => b.type === 'yard');
  pYard.hp = Math.max(1, Math.floor(pYard.maxHp * 0.2));
  const foe = rw.addUnit('enemy', 'tyrant', pYard.x + 2, pYard.y);
  assert.equal(maybeTriggerLastStand(rw, pYard, foe), false, 'Already-used Last Stand returns false cleanly without throwing');

  // Advance to 90s and destroy enemy yard so endgame sweep runs without crashing!
  rw.tickCount = 90 * TICK_RATE;
  for (const b of rw.buildingsOf('enemy')) b.dead = true;
  assert.doesNotThrow(() => tickEndgameSweep(rw), 'tickEndgameSweep runs cleanly after save/load');

  // Legacy corrupted snapshot (lastStandUsed: {}, _endgameSwept: false) also recovers cleanly!
  const legacySnap = { ...snap, lastStandUsed: {}, _endgameSwept: false };
  const legacyRestored = deserializeMatch(legacySnap);
  const lw = legacyRestored.match.world;
  assert.ok(lw.lastStandUsed instanceof Set, 'Legacy {} lastStandUsed coerced to Set');
  assert.ok(lw._endgameSwept instanceof Set, 'Legacy boolean _endgameSwept coerced to Set');
  lw.lastStandUsed = {}; // Even direct runtime corruption guarded defensively!
  lw._endgameSwept = true;
  const lyard = lw.buildingsOf('player').find(b => b.type === 'yard');
  lyard.hp = Math.max(1, Math.floor(lyard.maxHp * 0.2));
  assert.doesNotThrow(() => maybeTriggerLastStand(lw, lyard, foe), 'Defensive Set guard prevents maybeTriggerLastStand crash');
  lw.tickCount = 90 * TICK_RATE;
  assert.doesNotThrow(() => tickEndgameSweep(lw), 'Defensive Set guard prevents tickEndgameSweep crash');
});

test('Phase 17.2: saveController blocks local quick-save and quick-load during online Arena matches', () => {
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  try {
    globalThis.document = {
      getElementById: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      body: { classList: { contains: () => false } },
    };
    globalThis.window = { addEventListener: () => {} };
    const m = createMatch({ seed: 17201, map: 'plains', mode: GAME_MODES.classic });
    const app = {
      match: m,
      world: m.world,
      lockstep: null,
      game: { isArena: true, started: true },
      camera: { x: 48, y: 48, dist: 24, yaw: 0 },
      input: null,
      sound: null,
      startGame() { throw new Error('Must not load local save during Arena match'); },
    };
    const ctrl = createSaveController(app);
    assert.equal(ctrl.quickSaveMatch(false), false, 'quickSaveMatch refused while in Arena match');
    assert.equal(ctrl.quickLoadMatch(), false, 'quickLoadMatch refused while in Arena match');
    assert.ok(m.world.messages.some(msg => msg.text.includes('Arena')), 'User notified why Arena quick-save is disabled');
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
  }
});

test('Phase 17.3: arenaHudRenderer MVP badge displays real seat agentName & true faction instead of hardcoded seat id', () => {
  const seats = presetSeats(2, false, 'normal', false);
  seats[0].faction = 'enemy';
  seats[1].faction = 'player';
  const m = createMatch({ seed: 17301, map: 'plains', mode: GAME_MODES.classic, seats });
  const w = m.world;
  w.winner = 'player';
  const ace = w.addUnit('player', 'tyrant', 20, 20);
  ace.kills = 7;
  w.lastStandUsed = new Set(['player']);

  const powerBarEl = { hidden: true, innerHTML: '', querySelector: () => null };
  renderArenaPowerBar({
    powerBarEl,
    active: true,
    world: w,
    seatMeta: [
      { side: 'player', faction: 'enemy', color: 'crimson', agentName: 'Crimson-Commander' },
      { side: 'enemy', faction: 'player', color: 'cyan', agentName: 'Azure-Bot' },
    ],
    seriesInfo: null,
  });
  assert.equal(powerBarEl.hidden, false);
  assert.match(powerBarEl.innerHTML, /Crimson-Commander/, 'MVP badge uses real agentName');
  assert.match(powerBarEl.innerHTML, /背水一战|Last Stand/, 'Last Stand badge renders cleanly from Set.size');
});
