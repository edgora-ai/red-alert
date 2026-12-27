import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES, T } from '../src/config.js';
import { Input } from '../src/input/input.js';
import { setLang, locText } from '../src/i18n/i18n.js';

function makeInput(world, pickTarget = null) {
  const game = { selection: new Set(), markers: [], userCam: false, userPlay: false };
  const cam = { x: 20, y: 76, dist: 22, yaw: 0.45 };
  const sound = { unlock() {}, play() {}, setSetting() {} };
  const input = Object.create(Input.prototype);
  Object.assign(input, {
    game, world, cam, sound, renderer: null,
    groups: {}, camBookmarks: {}, keys: new Set(),
    attackMove: false, patrolMode: false, reverseMode: false,
    updateCursorState() {},
    pickAt() { return pickTarget; },
  });
  return input;
}

test('V74: Rally-to-Unit tracks moving hero, auto-enrolls reinforcements into leader control group, Ore Rally routes new harvesters, and Hero Overcharge right-click works', () => {
  const { world } = createMatch({ seed: 7401, map: 'standard', mode: GAME_MODES.classic });
  const yard = world.buildingsOf('player')[0];
  const fac = world.addBuilding('player', 'factory', yard.tx + 4, yard.ty);
  const leader = world.addUnit('player', 'titan', yard.x + 8, yard.y - 6);
  assert.ok(fac && leader, 'war factory and leader titan spawned');

  // 1) Rally War Factory onto moving Titan leader
  const input = makeInput(world, leader);
  input.groups['1'] = [leader.id];
  input.game.selection = new Set([fac.id]);
  input.rightCommand(leader.x, leader.y, false);
  assert.equal(fac.rally.followId, leader.id, 'rally binds live followId to leader unit');
  assert.equal(fac.rally.attackMove, true, 'follow rally defaults to attack-move reinforcement');

  // Move leader across map before reinforcement finishes spawning
  leader.x = 46.5;
  leader.y = 44.5;
  const fresh = world.spawnUnitNear('player', 'cheetah', fac);
  assert.ok(fresh, 'reinforcement cheetah spawned');
  assert.equal(fresh.order.type, 'attackmove', 'reinforcement receives attackmove order');
  assert.ok(Math.hypot(fresh.order.x - 46.5, fresh.order.y - 44.5) < 0.2, 'reinforcement targets leader LIVE coordinates');

  // Auto-join leader control group #1
  assert.equal(input.autoAssignReinforcement(fresh.id, fac.rally.followId), true);
  assert.ok(input.groups['1'].includes(fresh.id), 'reinforcement auto-enrolled into leader control group #1');

  // EN zero-CJK check on follow rally toast
  setLang('en');
  try {
    const followMsg = world.messages.find(m => m.text.includes('集结点已跟随'));
    assert.ok(followMsg && !/[\u4e00-\u9fff]/.test(locText(followMsg.text)), 'follow rally toast translates cleanly to EN');
  } finally {
    setLang('zh');
  }

  // 2) Ore Rally on War Factory routes newly produced harvesters to expansion patch
  let oreX = -1, oreY = -1;
  for (let ty = 10; ty < world.h - 10 && oreX < 0; ty++) {
    for (let tx = 10; tx < world.w - 10; tx++) {
      if (world.tileAt(tx, ty) === T.ORE && Math.hypot(tx - fac.x, ty - fac.y) > 10) {
        oreX = tx + 0.5; oreY = ty + 0.5; break;
      }
    }
  }
  const inputOre = makeInput(world, null);
  inputOre.game.selection = new Set([fac.id]);
  inputOre.rightCommand(oreX, oreY, false);
  assert.equal(fac.rally.oreRally, true, 'right-clicking ore with War Factory sets oreRally');
  const newHarv = world.spawnUnitNear('player', 'harvester', fac);
  assert.ok(newHarv, 'new harvester spawned');
  assert.equal(Math.floor(newHarv.harvest.prefX), Math.floor(oreX), 'new harvester inherits expansion ore rally prefX');

  setLang('en');
  try {
    const oreMsg = world.messages.find(m => m.text.includes('定向至指定矿区'));
    assert.ok(oreMsg && !/[\u4e00-\u9fff]/.test(locText(oreMsg.text)), 'ore rally toast translates cleanly to EN');
  } finally {
    setLang('zh');
  }

  // 3) Hero Overcharge Right-Click: Vanguard right-clicking friendly Laser Tower moves directly to overcharge it
  const laser = world.addBuilding('player', 'laser', yard.tx - 3, yard.ty);
  const vanguard = world.addUnit('player', 'vanguard', yard.x + 12, yard.y - 12);
  const inputHero = makeInput(world, laser);
  inputHero.game.selection = new Set([vanguard.id]);
  inputHero.rightCommand(laser.x, laser.y, false);
  assert.equal(vanguard.order.type, 'move', 'vanguard ordered to move into laser overcharge radius');
  assert.ok(Math.hypot(vanguard.order.x - laser.x, vanguard.order.y - laser.y) < 0.2, 'vanguard routes directly to friendly laser tower');
});
