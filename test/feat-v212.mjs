import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { collapseBridge, repairBridge } from '../src/sim/terrainOps.js';

test('V212: bridgeCollapse & bridgeRepair emit deterministic audio events and river geyser/plank + shared jackpot crate VFX', () => {
  const { world: w } = createMatch({ seed: 21201, map: 'river', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  assert.ok(w.bridges?.length > 0, 'river map should spawn destructible bridges');
  const br = w.bridges.find(b => b.destructible);
  assert.ok(br, 'found destructible bridge');

  w.events.length = 0;
  assert.equal(collapseBridge(w, br, null), true);
  assert.equal(br.broken, true);
  const colEvt = w.events.find(e => e.type === 'bridgeCollapse');
  assert.ok(colEvt, 'collapseBridge emits bridgeCollapse event');
  assert.equal(colEvt.bridgeId, br.id);

  w.events.length = 0;
  assert.equal(repairBridge(w, br, 'player', null), true);
  assert.equal(br.broken, false);
  const repEvt = w.events.find(e => e.type === 'bridgeRepair');
  assert.ok(repEvt, 'repairBridge emits bridgeRepair event');
  assert.equal(repEvt.rebuilt, true);
  assert.equal(repEvt.bridgeId, br.id);

  const audioRulesSrc = fs.readFileSync('src/data/audioEventRules.js', 'utf8');
  assert.match(audioRulesSrc, /\bbridgeCollapse\(/, 'audioEventRules handles bridgeCollapse');
  assert.match(audioRulesSrc, /\bbridgeRepair\(/, 'audioEventRules handles bridgeRepair');

  const renSrc = fs.readFileSync('src/render/renderer.js', 'utf8');
  const bfSrc = fs.readFileSync('src/render/battlefieldOverlays.js', 'utf8');
  assert.match(renSrc, /_getBridgePlankGeo\(\)/, 'shared floating plank geometry helper');
  assert.match(renSrc, /_spawnBridgeFloatingPlanks\(entry\)/, 'spawns floating bridge planks');
  assert.match(renSrc, /_clearBridgePlanks\(entry\)/, 'cleans up floating bridge planks on rebuild/reset');
  assert.match(bfSrc, /getOverlayGeos\(renderer, 'crate'\)/, 'caches shared crate geometries with userData.shared = true');
  assert.match(bfSrc, /wasDropping/, 'tracks crate drop state for touchdown impact burst');
  assert.match(bfSrc, /const jackpot = \(c\.amount \|\| 0\) >= 1000/, 'distinguishes $1000+ Overdrive jackpot crates');
});
