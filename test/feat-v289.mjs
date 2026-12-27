import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { Commander } from '../src/sim/ai.js';

test('V289: Normal/Hard AI dodgeSuper evacuates Harvesters, MCVs & Engineers out of incoming Superweapons while Easy AI stays merciful', () => {
  // Normal AI
  const { world: w } = createMatch({ seed: 28901, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');
  const gx = eYard.x - 4, gy = eYard.y - 2;
  const harv = w.addUnit('enemy', 'harvester', gx + 0.8, gy);
  const mcv = w.addUnit('enemy', 'mcv', gx - 0.8, gy);
  const eng = w.addUnit('enemy', 'engineer', gx, gy + 0.8);
  harv.order = { type: 'idle' };
  mcv.order = { type: 'idle' };
  eng.order = { type: 'idle' };

  w.strikes.push({ side: 'player', kind: 'nuke', x: gx, y: gy, r: 5.2, t: 3 * TICK_RATE });
  const ai = new Commander(w, 'enemy', 'normal');
  ai.dodgeCd = 0;
  ai.dodgeSuper();

  assert.equal(harv.order?.type, 'move', 'Normal AI evacuates Harvester out of nuke blast zone');
  assert.equal(mcv.order?.type, 'move', 'Normal AI evacuates MCV out of nuke blast zone');
  assert.equal(eng.order?.type, 'move', 'Normal AI evacuates Engineer out of nuke blast zone');
  for (const u of [harv, mcv, eng]) {
    assert.ok(u.order.x >= 1.5 && u.order.x <= w.w - 1.5 && u.order.y >= 1.5 && u.order.y <= w.h - 1.5, 'Evade target clamped in bounds');
  }

  // Easy AI stays merciful on unarmed eco units
  const { world: w2 } = createMatch({ seed: 28902, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'easy', false) });
  const eYard2 = w2.buildingsOf('enemy').find(b => b.type === 'yard');
  const gx2 = eYard2.x - 4, gy2 = eYard2.y - 2;
  const easyHarv = w2.addUnit('enemy', 'harvester', gx2 + 0.5, gy2);
  easyHarv.order = { type: 'idle' };
  w2.strikes.push({ side: 'player', kind: 'ion', x: gx2, y: gy2, r: 4.5, t: 3 * TICK_RATE });
  const aiEasy = new Commander(w2, 'enemy', 'easy');
  aiEasy.dodgeCd = 0;
  aiEasy.dodgeSuper();
  assert.equal(easyHarv.order?.type, 'idle', 'Easy AI does not micro-evade unarmed Harvesters');
});
