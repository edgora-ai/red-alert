import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { deployMinefield, MINE_RULES } from '../src/sim/mines.js';
import { computeEntityStatusChips } from '../src/render/entityHud.js';
import { locText } from '../src/i18n/i18n.js';
import { T } from '../src/config.js';

// 1. Sapper Engineer automatic mine-clearing aura disarms enemy mines safely (+$50 salvage, zero self-detonation)
{
  const { world } = createMatch({ seed: 14101, map: 'plains' });
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) world.tiles[world.idx(50 + dx, 50 + dy)] = T.GRASS;
  const enemyEng = world.addUnit('enemy', 'engineer', 50.5, 50.5);
  enemyEng.dir = 0;
  world.credits.enemy = 5000;
  assert.equal(deployMinefield(world, 'enemy', enemyEng), true);
  assert.equal(world.mines.length, 3);
  for (let i = 0; i < MINE_RULES.armTicks + 2; i++) world.tick();

  const mine0 = world.mines[0];
  const playerEng = world.addUnit('player', 'engineer', mine0.x - 1.8, mine0.y);
  const hpBefore = playerEng.hp;
  const credBefore = world.credits.player;
  world.messages.length = 0;
  world.tick();

  assert.ok(world.mines.length < 3, 'engineer disarms nearby armed enemy mine(s)');
  assert.equal(playerEng.hp, hpBefore, 'engineer takes zero mine blast damage while sweeping');
  assert.ok(world.credits.player >= credBefore + MINE_RULES.disarmBounty, 'awards +$50 salvage per disarmed mine');
  const enMsg = locText(world.messages.at(-1)?.text || '', true);
  assert.match(enMsg, /disarmed enemy stealth mine/i);
  assert.equal(/[\u4e00-\u9fff]/.test(enMsg), false, 'disarm toast EN has zero CJK');
}

// 2. Tactical Hold-Fire ([Alt+H]): blocks auto-fire to keep Mirage Tank / Sniper stealthed, while obeying manual attack!
{
  const { world } = createMatch({ seed: 14102, map: 'plains' });
  const mirage = world.addUnit('player', 'mirage', 30.5, 30.5);
  const enemy = world.addUnit('enemy', 'rifle', 34.0, 30.5);
  const enemyHp0 = enemy.hp;

  // Enable Hold-Fire
  world.messages.length = 0;
  assert.equal(world.issueCommand('player', { type: 'toggleHoldFire', ids: [mirage.id] }), true);
  assert.equal(mirage.holdFire, true);
  const onEn = locText(world.messages.at(-1)?.text || '', true);
  assert.match(onEn, /Hold-Fire ON/i);
  assert.equal(/[\u4e00-\u9fff]/.test(onEn), false);

  // 3D overhead 🔇HOLD badge visible to friendly, hidden from hostile
  const chipsEn = computeEntityStatusChips(world, mirage, true);
  assert.ok(chipsEn.some(c => c.text === '🔇HOLD'), 'friendly Hold-Fire unit displays 🔇HOLD 3D chip');

  // Tick 30 frames: Mirage Tank holds fire and stays uncloaked/undiscovered!
  for (let i = 0; i < 30; i++) world.tick();
  assert.equal(enemy.hp, enemyHp0, 'Hold-Fire mirage does NOT auto-shoot nearby rifleman');
  assert.equal(mirage.cloak || 0, 0, 'Hold-Fire preserves Mirage Tank stealth cloak');

  // Explicit manual right-click Focus-Fire STILL fires immediately (and deals ambush damage!)
  world.issueCommand('player', { type: 'attack', ids: [mirage.id], targetId: enemy.id });
  for (let i = 0; i < 15; i++) world.tick();
  assert.ok(enemy.dead || enemy.hp < enemyHp0, 'explicit manual attack overrides Hold-Fire immediately');

  // Toggle Hold-Fire OFF restores weapons free
  world.messages.length = 0;
  assert.equal(world.issueCommand('player', { type: 'toggleHoldFire', ids: [mirage.id] }), true);
  assert.equal(mirage.holdFire, false);
  const offEn = locText(world.messages.at(-1)?.text || '', true);
  assert.match(offEn, /Weapons Free/i);
  assert.equal(/[\u4e00-\u9fff]/.test(offEn), false);
}

console.log('V141 sapper mine-clearing aura & Hold-Fire stealth ambush PASS');
