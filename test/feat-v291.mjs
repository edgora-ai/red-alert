import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { collectCasterSummary } from '../src/render/ui.js';

test('V291: collectCasterSummary surfaces live Superweapon readiness, Strategic Landmarks & Lv2+ Aces per team with zero EN CJK', () => {
  const { world: w } = createMatch({ seed: 29101, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  w.spectating = true;
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');

  // Player owns Ion Cannon READY, 2 Landmarks, 1 Lv2 Ace
  w.upgrades.player.owned.add('super');
  w.superCd.player = 0;
  w.addBuilding('player', 'derrick', yard.tx + 6, yard.ty + 2);
  w.addBuilding('player', 'uplink', yard.tx + 6, yard.ty + 6);
  const ace = w.addUnit('player', 'prism', yard.x + 4, yard.y + 4);
  ace.level = 2;

  // Enemy owns Nuke cooling down (42s), 1 Landmark, 2 Aces
  w.upgrades.enemy.owned.add('super');
  w.superCd.enemy = 42 * TICK_RATE;
  w.addBuilding('enemy', 'hospital', eYard.tx - 6, eYard.ty);
  const eAce1 = w.addUnit('enemy', 'apoc', eYard.x - 4, eYard.y);
  const eAce2 = w.addUnit('enemy', 'tyrant', eYard.x - 6, eYard.y);
  eAce1.level = 2; eAce2.level = 2;

  const en = collectCasterSummary(w, true);
  assert.ok(en, 'Expected caster summary in spectator mode');
  assert.equal(en.left.landmarks, 2);
  assert.equal(en.left.aces, 1);
  assert.equal(en.left.superStatus?.ready, true);
  assert.equal(en.left.superStatus?.label, '⚡ READY');
  assert.equal(en.right.landmarks, 1);
  assert.equal(en.right.aces, 2);
  assert.equal(en.right.superStatus?.ready, false);
  assert.equal(en.right.superStatus?.label, '☢ 42s');
  assert.equal(/[\u4e00-\u9fff]/.test(en.left.superStatus.label + en.right.superStatus.label + en.left.name + en.right.name), false, 'EN caster telemetry zero CJK');

  const zh = collectCasterSummary(w, false);
  assert.equal(zh.left.superStatus?.label, '⚡ 就绪');
  assert.equal(zh.right.superStatus?.label, '☢ 42s');

  // Respects noSuperweapons mutator
  w.noSuperweapons = true;
  const noSw = collectCasterSummary(w, true);
  assert.equal(noSw.left.superStatus, null);
  assert.equal(noSw.right.superStatus, null);
});
