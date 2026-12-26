import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { resolveSuperTimerTarget } from '../src/render/ui.js';

test('V153: resolveSuperTimerTarget aims own ready Superweapon & focuses recharging/scouted bases with strict fog safety', () => {
  const { world } = createMatch({ mode: 'classic', map: 'standard', seed: 15301 });
  const pYard = world.buildingsOf('player').find(b => b.type === 'yard');
  const pRadar = world.addBuilding('player', 'radar', pYard.tx + 4, pYard.ty);
  const eYard = world.buildingsOf('enemy').find(b => b.type === 'yard');
  const eRadar = world.addBuilding('enemy', 'radar', eYard.tx - 4, eYard.ty);

  // Not owned yet -> null
  assert.equal(resolveSuperTimerTarget(world, 'player'), null);

  // Own ready Superweapon -> aim
  world.upgrades.player.owned.add('super');
  world.superCd.player = 0;
  assert.deepEqual(resolveSuperTimerTarget(world, 'player'), { action: 'aim' });

  // Own recharging Superweapon -> focus own Radar Spire
  world.superCd.player = 30 * 90;
  const pFocus = resolveSuperTimerTarget(world, 'player');
  assert.equal(pFocus.action, 'focus');
  assert.equal(pFocus.id, pRadar.id);

  // Enemy Superweapon hidden in Fog -> MUST return null (zero fog cheat!)
  world.upgrades.enemy.owned.add('super');
  world.superCd.enemy = 30 * 45;
  world.fog.fill(0);
  world.updateFog();
  assert.equal(resolveSuperTimerTarget(world, 'enemy'), null, 'hidden enemy superweapon base never leaks coordinates');

  // Once scouted (visible in fog) -> focuses enemy Radar cleanly!
  world.fog[Math.floor(eRadar.y) * world.w + Math.floor(eRadar.x)] = 2;
  const eFocus = resolveSuperTimerTarget(world, 'enemy');
  assert.equal(eFocus?.action, 'focus');
  assert.equal(eFocus?.id, eRadar.id);

  // Replay mode focuses enemy base regardless of player fog
  world.fog.fill(0);
  world.replaying = true;
  const rFocus = resolveSuperTimerTarget(world, 'enemy');
  assert.equal(rFocus?.action, 'focus');
  assert.equal(rFocus?.id, eRadar.id);
});
