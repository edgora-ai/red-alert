import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { ECON } from '../src/config.js';
import { computeHarvesterCargoFrac, computeEntityStatusChips } from '../src/render/entityHud.js';
import { Input } from '../src/render/input.js';

// 1. Harvester 3D cargo fraction helper (friendly visible, enemy hidden, clamped 0..1)
{
  const { world } = createMatch({ seed: 13501, map: 'standard' });
  const myHarv = world.unitsOf('player').find(u => u.type === 'harvester');
  const enemyHarv = world.unitsOf('enemy').find(u => u.type === 'harvester');
  assert.ok(myHarv && enemyHarv, 'both sides start with a harvester');
  myHarv.load = 0;
  assert.equal(computeHarvesterCargoFrac(world, myHarv), 0, 'empty harvester has 0 cargo');
  myHarv.load = ECON.loadAmount / 2;
  assert.ok(Math.abs(computeHarvesterCargoFrac(world, myHarv) - 0.5) < 1e-6, 'half-full harvester reports 0.5');
  myHarv.load = ECON.loadAmount * 2;
  assert.equal(computeHarvesterCargoFrac(world, myHarv), 1, 'clamped at 1.0');
  assert.equal(computeHarvesterCargoFrac(world, enemyHarv), null, 'never leaks enemy harvester load');
  world.replaying = true;
  assert.equal(computeHarvesterCargoFrac(world, enemyHarv), (enemyHarv.load || 0) / ECON.loadAmount, 'replay viewer can inspect enemy harvester cargo');
  world.replaying = false;
}

// 2. 3D overhead ⚡OFF / ⚡断电 badge on selectively powered-off buildings (friendly visible, enemy hidden)
{
  const { world } = createMatch({ seed: 13502, map: 'standard' });
  const myRef = world.buildingsOf('player').find(b => b.type === 'refinery');
  const enemyRef = world.buildingsOf('enemy').find(b => b.type === 'refinery');
  assert.ok(myRef && enemyRef);
  assert.equal(computeEntityStatusChips(world, myRef, true).length, 0, 'online refinery has no status chip');
  myRef.poweredOff = true;
  const enChips = computeEntityStatusChips(world, myRef, true);
  const zhChips = computeEntityStatusChips(world, myRef, false);
  assert.equal(enChips.length, 1);
  assert.equal(enChips[0].text, '⚡OFF');
  assert.equal(zhChips[0].text, '⚡断电');

  enemyRef.poweredOff = true;
  assert.equal(computeEntityStatusChips(world, enemyRef, true).length, 0, 'never leaks enemy poweredOff status');
  world.replaying = true;
  assert.equal(computeEntityStatusChips(world, enemyRef, true)[0].text, '⚡OFF', 'replay viewer sees enemy ⚡OFF');
  world.replaying = false;
}

// 3. Fleeing harvester prefers online refinery over powered-off closer refinery + records lastHitTick
{
  const { world } = createMatch({ seed: 13503, map: 'standard' });
  const harv = world.unitsOf('player').find(u => u.type === 'harvester');
  const nearRef = world.buildingsOf('player').find(b => b.type === 'refinery');
  const farRef = world.addBuilding('player', 'refinery', nearRef.tx + 10, nearRef.ty);
  nearRef.poweredOff = true;
  harv.x = nearRef.x + 1;
  harv.y = nearRef.y + 1;
  harv.load = 200;
  world.tickCount = 50;
  const enemyTank = world.addUnit('enemy', 'tyrant', harv.x + 2, harv.y);
  world.onDamaged(harv, enemyTank);
  assert.equal(harv.lastHitTick, 50, 'onDamaged stamps deterministic lastHitTick');
  assert.equal(harv.harvest?.state, 'toRefinery', 'loaded harvester flees to refinery');
  assert.equal(harv.harvest?.refId, farRef.id, 'fleeing harvester prefers online refinery over powered-off refinery');
}

// 4. cycleIdleProducer skips powered-off factories/barracks & autoMacro skips powered-off factory
{
  const { world } = createMatch({ seed: 13504, map: 'standard' });
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  const fac1 = world.addBuilding('player', 'factory', yard.tx + 5, yard.ty);
  const fac2 = world.addBuilding('player', 'factory', yard.tx + 10, yard.ty);
  fac1.poweredOff = true;
  // Give yard a queue so only factories are idle
  yard.queue.push('power');
  const bar = world.buildingsOf('player').find(b => b.type === 'barracks');
  if (bar) bar.queue.push('rifle');

  const input = Object.create(Input.prototype);
  input.world = world;
  input.game = { selection: new Set(), userCam: false };
  input.cam = { x: 0, y: 0 };
  input.sound = { play() {} };
  input.updateCursorState = () => {};

  const picked = input.cycleIdleProducer(false);
  assert.equal(picked?.id, fac2.id, 'cycleIdleProducer skips powered-off fac1 and selects online fac2');

  // Auto-macro harvester recovery must queue into online fac2, never powered-off fac1
  for (const h of world.unitsOf('player').filter(u => u.type === 'harvester')) h.dead = true;
  world.autoMacro.player = true;
  world.credits.player = 5000;
  world.tickAutoMacro();
  assert.equal(fac1.queue.length, 0, 'autoMacro never queues harvester into powered-off factory');
  assert.equal(fac2.queue[0], 'harvester', 'autoMacro queues emergency harvester into online factory');
}

console.log('V135 3D offline/cargo HUD & poweredOff parity PASS');
