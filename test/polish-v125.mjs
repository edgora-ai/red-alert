import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { collectMinimapOrderVectors } from '../src/render/minimap.js';

test('V125: minimap order vectors map move/attackmove/escort/attack orders cleanly and obey Fog of War', () => {
  const w = createSkirmish(12501, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const t1 = w.addUnit('player', 'cheetah', yard.x + 2, yard.y + 2);
  const t2 = w.addUnit('player', 'cheetah', yard.x + 3, yard.y + 2);
  const vip = w.addUnit('player', 'mcv', yard.x + 10, yard.y + 6);
  const farFoe = w.addUnit('enemy', 'tyrant', w.w - 4, w.h - 4);
  const nearFoe = w.addUnit('enemy', 'rifle', yard.x + 7, yard.y + 2);
  w.updateFog();

  t1.order = { type: 'attackmove', x: yard.x + 18, y: yard.y + 12 };
  t2.order = { type: 'escort', targetId: vip.id, x: vip.x, y: vip.y };
  const t3 = w.addUnit('player', 'cheetah', yard.x + 2, yard.y + 4);
  t3.order = { type: 'attack', targetId: nearFoe.id };
  const t4 = w.addUnit('player', 'cheetah', yard.x + 3, yard.y + 4);
  t4.order = { type: 'attack', targetId: farFoe.id };

  const sel = new Set([t1.id, t2.id, t3.id, t4.id]);
  const vecs = collectMinimapOrderVectors(w, sel, 24);
  assert.equal(vecs.length, 3, 'visible orders produce 3 vectors; fogged enemy attack target is withheld');
  assert.equal(vecs.find(v => v.type === 'attackmove')?.color, '#ff7c45');
  assert.equal(vecs.find(v => v.type === 'escort')?.color, '#46f0ff');
  assert.equal(vecs.find(v => v.type === 'attack')?.color, '#ff6248');

  // Trivial <1.2 tile distance is filtered to avoid clutter
  t1.order = { type: 'move', x: t1.x + 0.4, y: t1.y + 0.2 };
  const vecs2 = collectMinimapOrderVectors(w, new Set([t1.id]), 24);
  assert.equal(vecs2.length, 0);
});
