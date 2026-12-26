import test from 'node:test';
import assert from 'node:assert/strict';
import { T, GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { findNearestOre, findRefinery } from '../src/sim/economy.js';

test('V267: Harvesters deterministically prefer safe ore veins & unbesieged refineries without peeking at cloaked ambushes', () => {
  const { world: w } = createMatch({ seed: 26701, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  // Clear all ore to create a clean 2-patch controlled test
  for (let i = 0; i < w.ore.length; i++) {
    w.ore[i] = 0;
    if (w.tiles[i] === T.ORE) w.tiles[i] = T.GRASS;
  }
  const harv = w.unitsOf('player').find(u => u.type === 'harvester') || w.addUnit('player', 'harvester', 24, 24);
  harv.x = 24.5; harv.y = 24.5;

  // Patch A is closer (dist 5) but camped by an enemy Tyrant tank; Patch B is safe (dist 11)
  const setOre = (tx, ty) => { const idx = w.idx(tx, ty); w.tiles[idx] = T.ORE; w.ore[idx] = 600; };
  setOre(29, 24);
  setOre(13, 24);
  const raider = w.addUnit('enemy', 'tyrant', 30, 24);

  const safePick = findNearestOre(w, harv.x, harv.y, harv.id, 'player');
  assert.deepEqual(safePick, { x: 13, y: 24 }, 'harvester avoids enemy-camped closer ore tile and routes to safe ore patch');

  // Cloaked stealth sniper at Patch A does NOT leak its ambush position to harvester routing
  raider.dead = true;
  const sniper = w.addUnit('enemy', 'sniper', 30, 24);
  sniper.cloak = 0;
  const ambushPick = findNearestOre(w, harv.x, harv.y, harv.id, 'player');
  assert.deepEqual(ambushPick, { x: 29, y: 24 }, 'cloaked enemy sniper never leaks ambush through ore routing');

  // Refinery siege avoidance: closer forward refinery under enemy raid yields to safer home refinery
  for (const b of w.buildingsOf('player').filter(x => x.type === 'refinery')) b.dead = true;
  const fwdRef = w.addBuilding('player', 'refinery', 28, 22);
  const safeRef = w.addBuilding('player', 'refinery', 16, 22);
  w.addUnit('enemy', 'apoc', fwdRef.x + 2, fwdRef.y);

  const chosenRef = findRefinery(w, harv);
  assert.equal(chosenRef?.id, safeRef.id, 'loaded harvester diverts away from besieged forward refinery to safe home refinery');
});
