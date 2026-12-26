import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { Commander, pickShatterFocusTarget } from '../src/sim/ai.js';

test('V260: Normal/Hard AI focuses shredded armored targets for Armor Shatter & retreats Lv2/Lv3 Aces earlier at 45% HP', () => {
  const { world: w } = createMatch({ seed: 26001, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');
  w.addBuilding('enemy', 'repair', eYard.tx - 5, eYard.ty);

  // 1) Armor Shatter focus-fire test
  const foeFull = w.addUnit('player', 'tyrant', eYard.x - 10, eYard.y - 4);
  const foeShred = w.addUnit('player', 'apoc', eYard.x - 10, eYard.y - 6);
  foeShred.shred = 3;
  const aiPrism = w.addUnit('enemy', 'prism', eYard.x - 15, eYard.y - 6);

  const plan = pickShatterFocusTarget(w, 'enemy', 13);
  assert.ok(plan && plan.target.id === foeShred.id, 'shred x3 Apoc selected over unshredded Tyrant');
  assert.ok(plan.attackers.some(u => u.id === aiPrism.id));

  const ai = new Commander(w, 'enemy', 'normal');
  ai.shatterFocusCd = 0;
  ai.focusShreddedTargets();
  assert.equal(aiPrism.order?.type, 'attack');
  assert.equal(aiPrism.targetId, foeShred.id);

  // 2) Lv2 Ace preservation at 42% HP (between old 32% and new 45% threshold)
  const aceApoc = w.addUnit('enemy', 'apoc', eYard.x - 8, eYard.y - 10);
  aceApoc.level = 2;
  aceApoc.hp = Math.round(aceApoc.maxHp * 0.42);
  aceApoc.lastHitTick = w.tickCount;
  ai.retreatCd = 0;
  ai.retreatDamagedElites();
  assert.ok(aceApoc.order && aceApoc.order.type !== 'idle', 'Lv2 Ace retreats early at 42% HP to preserve veterancy');
  assert.ok(foeFull.hp > 0);
});
