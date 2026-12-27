import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';

test('V295: Idle Engineer autonomously restores nearby destroyed bridge unless hostile armor guards the hut', () => {
  const { world: w } = createMatch({ seed: 29501, map: 'river', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const huts = [...w.entities.values()].filter(e => !e.dead && e.kind === 'building' && e.type === 'bridge_hut');
  assert.ok(huts.length >= 1, 'River map must have bridge_hut');
  const hut = huts[0];
  const br = w.bridges.find(b => b.id === hut.bridgeId);
  assert.ok(br && br.destructible, 'Bridge must be destructible');

  // Blow up the bridge!
  br.broken = true;
  br.hp = 0;
  assert.equal(br.broken, true);

  // Guarded by enemy tank within 3 tiles -> idle engineer must NOT suicide into ambush
  const guard = w.addUnit('enemy', 'tyrant', hut.x + 2.5, hut.y);
  guard.stance = 'hold';
  const eng = w.addUnit('player', 'engineer', hut.x - 4.2, hut.y);
  for (let i = 0; i < 18; i++) w.tick();
  assert.equal(eng.order?.type === 'capture', false, 'Engineer must not walk into guarded bridge ambush');
  assert.equal(br.broken, true);

  // Clear all hostile guards near hut -> idle engineer automatically walks to hut and repairs the bridge!
  for (const e of [...w.entities.values()]) {
    if (e.kind === 'unit' && w.hostile('player', e.side) && Math.hypot(e.x - hut.x, e.y - hut.y) < 8) {
      e.dead = true;
      w.entities.delete(e.id);
    }
  }
  for (let i = 0; i < 150 && br.broken; i++) w.tick();
  assert.equal(br.broken, false, 'Idle Engineer autonomously restored destroyed bridge');
  assert.equal(br.hp, br.maxHp, 'Restored bridge is at full HP');
});
