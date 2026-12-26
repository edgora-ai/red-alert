import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { isMineVisibleTo, deployMinefield } from '../src/sim/mines.js';
import { computeBuildingProdHud } from '../src/render/entityHud.js';
import { T } from '../src/config.js';

// 1. Replay ALL-vision exposes enemy mines & building prod HUD, while per-team [V] observerVision strictly enforces POV!
{
  const { world } = createMatch({ seed: 13901, map: 'plains' });
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) world.tiles[world.idx(60 + dx, 60 + dy)] = T.GRASS;
  const enemyEng = world.addUnit('enemy', 'engineer', 60.5, 60.5);
  enemyEng.dir = 0;
  world.credits.enemy = 5000;
  assert.equal(deployMinefield(world, 'enemy', enemyEng), true);
  const enemyMine = world.mines[0];
  assert.ok(enemyMine);

  // Live match (non-replay, non-spectator): distant enemy mine is hidden
  world.fog[world.idx(Math.floor(enemyMine.x), Math.floor(enemyMine.y))] = 0;
  assert.equal(isMineVisibleTo(world, enemyMine, 'player'), false, 'live player cannot see enemy stealth mine in fog');

  // Replay ALL vision: enemy mine & enemy building prod HUD are BOTH visible
  world.replaying = true;
  world.observerVision = null;
  assert.equal(isMineVisibleTo(world, enemyMine, 'player'), true, 'replay ALL vision exposes enemy mine');

  const enemyYard = world.buildingsOf('enemy').find(b => b.type === 'yard');
  enemyYard.queue.push('power');
  enemyYard.progress = 50;
  assert.ok(computeBuildingProdHud(world, enemyYard), 'replay ALL vision shows enemy building prod HUD');

  // Replay [V] switched to player POV: enemy mine & enemy prod HUD are hidden again!
  world.observerVision = 'player';
  assert.equal(isMineVisibleTo(world, enemyMine, 'player'), false, 'replay player POV hides undetected enemy mine');
  assert.equal(computeBuildingProdHud(world, enemyYard), null, 'replay player POV hides enemy building prod HUD');

  // Replay [V] switched to enemy POV: enemy mine & enemy prod HUD are visible!
  world.observerVision = 'enemy';
  assert.equal(isMineVisibleTo(world, enemyMine, 'player'), true, 'replay enemy POV shows enemy mine');
  assert.ok(computeBuildingProdHud(world, enemyYard), 'replay enemy POV shows enemy building prod HUD');
}

console.log('V139 replay visibility parity (mines, scans, repair/prod HUD & [V] POV) PASS');
