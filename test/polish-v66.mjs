import test from 'node:test';
import assert from 'node:assert/strict';
import { createSkirmish } from '../src/sim/world.js';
import { findNearestOre, findRefinery, updateHarvester } from '../src/sim/economy.js';
import { BUILDINGS, T, TICK_RATE } from '../src/config.js';

test('V66: Harvester anti-congestion spreading, manual expansion ore memory, toOre stall recovery & multi-refinery balancing', () => {
  const w = createSkirmish(6601, 'plains');
  // Create a clean local ore patch around (30, 30) and a distant expansion patch around (62, 62)
  for (let i = 0; i < w.ore.length; i++) {
    if (w.tiles[i] === T.ORE) { w.tiles[i] = T.GRASS; w.ore[i] = 0; }
  }
  const setOre = (tx, ty, amt = 1200) => { const idx = w.idx(tx, ty); w.tiles[idx] = T.ORE; w.ore[idx] = amt; };
  setOre(30, 30); setOre(31, 30); setOre(32, 30);
  setOre(62, 62); setOre(63, 62);

  // 1) Sibling harvesters spread across different ore tiles instead of shoving onto (30,30)
  const h1 = w.addUnit('player', 'harvester', 29.5, 30.5);
  const h2 = w.addUnit('player', 'harvester', 29.5, 30.5);
  updateHarvester(w, h1);
  updateHarvester(w, h2);
  assert.equal(h1.harvest.state, 'toOre');
  assert.equal(h2.harvest.state, 'toOre');
  assert.notEqual(`${h1.harvest.oreTx},${h1.harvest.oreTy}`, `${h2.harvest.oreTx},${h2.harvest.oreTy}`,
    'sibling harvesters must spread onto different ore tiles instead of stacking on the exact same tile');

  // 2) Manual right-click harvest (cmdHarvest with x,y) targets clicked expansion ore field & remembers prefX/prefY
  w.issueCommand('player', { type: 'harvest', ids: [h2.id], x: 62.5, y: 62.5 });
  assert.equal(h2.harvest.state, 'toOre');
  assert.ok(h2.harvest.oreTx >= 62 && h2.harvest.oreTy === 62, `manual harvest targets expansion ore (${h2.harvest.oreTx},${h2.harvest.oreTy})`);
  assert.ok(Math.hypot(h2.harvest.prefX - 62.5, h2.harvest.prefY - 62.5) <= 2, 'preferred expansion patch is remembered');

  // After returning from delivery (idle with 0 load), h2 returns to its remembered expansion patch!
  h2.x = 25; h2.y = 25; h2.load = 0; h2.harvest.state = 'idle'; h2.harvest.scanCd = 0;
  updateHarvester(w, h2);
  assert.ok(h2.harvest.oreTx >= 62, 'harvester continues mining player-chosen expansion patch until depleted');

  // 3) toOre stall recovery reroutes stalled harvester after 180 ticks to an alternate ore tile
  h1.harvest = { state: 'toOre', oreTx: 30, oreTy: 30, timer: 0, oreStallN: 179, oreStallX: h1.x, oreStallY: h1.y };
  h1.path = [{ x: 30.5, y: 30.5 }];
  updateHarvester(w, h1);
  assert.notEqual(`${h1.harvest.oreTx},${h1.harvest.oreTy}`, '30,30', 'stalled toOre harvester automatically reroutes to an alternate ore tile');

  // 4) Multi-refinery load balancing distributes returning harvesters
  const r1 = w.addBuilding('player', 'refinery', 44, 44);
  const r2 = w.addBuilding('player', 'refinery', 48, 44);
  h1.harvest = { state: 'toRefinery', refId: r1.id };
  const h3 = w.addUnit('player', 'harvester', 46.5, 48);
  const chosenRef = findRefinery(w, h3);
  assert.equal(chosenRef.id, r2.id, 'findRefinery shifts returning truck to less-congested nearby refinery');
});

test('V66: Tactical [L] cmdPlaceNearBase faces enemy for defense & preserves >=70% Adjutant build progress', () => {
  const w = createSkirmish(6602, 'plains');
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const foeYard = w.buildingsOf('enemy').find(b => b.type === 'yard');
  assert.ok(yard && foeYard);

  // Defense turret placed via [L] cmdPlaceNearBase must orient toward hostile base (positive dot product)
  w.sides.player.placing = 'laser';
  const placed = w.cmdPlaceNearBase('player');
  assert.equal(placed, true);
  const laser = w.buildingsOf('player').find(b => b.type === 'laser');
  assert.ok(laser);
  const dot = (laser.x - yard.x) * (foeYard.x - yard.x) + (laser.y - yard.y) * (foeYard.y - yard.y);
  assert.ok(dot > 0, `quick-built Laser Turret (${laser.x},${laser.y}) must face toward enemy (${foeYard.x},${foeYard.y}) from Yard (${yard.x},${yard.y})`);

  // Adjutant zero-progress-loss guard: >=70% complete Radar is NOT wiped by low-power emergency power plant
  w.autoMacro.player = true;
  w.credits.player = 3000;
  w.power.player = { supply: 50, demand: 120, low: true };
  yard.queue = ['radar'];
  const radarNeed = BUILDINGS.radar.buildTime * TICK_RATE;
  yard.progress = Math.round(radarNeed * 0.85);
  w.tickAutoMacro();
  assert.equal(yard.queue[0], 'radar', 'Adjutant must NOT wipe an 85%-complete Radar');
  assert.equal(yard.queue[1], 'power', 'Adjutant queues emergency power plant immediately next at index 1');
  assert.equal(yard.progress, Math.round(radarNeed * 0.85), 'existing Radar build progress is preserved intact');
});
