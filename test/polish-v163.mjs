import test from 'node:test';
import assert from 'node:assert/strict';
import { T } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { embarkUnit, isNearLandShore, findNearestShoreTile } from '../src/sim/garrison.js';
import { resolveOrderVisualPoint, resolveOrderLineStyle } from '../src/render/renderer.js';
import { locText } from '../src/i18n/i18n.js';

test('V163: Hovercraft in deep water auto-routes to nearest shore and auto-unloads embarked squad on arrival', () => {
  const { world } = createMatch({ mode: 'classic', map: 'river', seed: 16301 });
  // Locate a deep-water tile (not near shore) in the river
  let waterPt = null;
  for (let ty = 20; ty < world.h - 20 && !waterPt; ty++) {
    for (let tx = 20; tx < world.w - 20; tx++) {
      if (world.tileAt(tx, ty) === T.WATER && !isNearLandShore(world, tx + 0.5, ty + 0.5, 2)) {
        waterPt = { x: tx + 0.5, y: ty + 0.5 };
        break;
      }
    }
  }
  assert.ok(waterPt, 'river map has deep water tile');
  const shore = findNearestShoreTile(world, waterPt.x, waterPt.y, 24);
  assert.ok(shore, 'findNearestShoreTile locates nearest landing shore');

  const hc = world.addUnit('player', 'hovercraft', waterPt.x, waterPt.y);
  const r1 = world.addUnit('player', 'rifle', waterPt.x, waterPt.y);
  const t1 = world.addUnit('player', 'cheetah', waterPt.x, waterPt.y);
  assert.equal(embarkUnit(world, r1, hc), true);
  assert.equal(embarkUnit(world, t1, hc), true);
  assert.equal(hc.cargo.length, 2);

  // Press [D] (deploy) in deep water -> auto-issues unloadAt to nearest shore!
  world.issueCommand('player', { type: 'deploy', ids: [hc.id] });
  assert.equal(hc.order?.type, 'unloadAt', 'deep-water deploy switches to auto-beach unloadAt');
  assert.deepEqual(resolveOrderVisualPoint(world, hc.order), { x: hc.order.x, y: hc.order.y });
  assert.equal(resolveOrderLineStyle(hc.order), 'special');

  const rawMsg = world.messages[world.messages.length - 1]?.text || '';
  const enMsg = locText(rawMsg, true);
  assert.match(enMsg, /nearest shore/i);
  assert.equal(/[\u4e00-\u9fff]/.test(enMsg), false, 'EN beach-landing message has zero CJK');

  // Tick simulation until Hovercraft reaches shore & auto-unloads!
  for (let i = 0; i < 360 && hc.cargo.length > 0; i++) world.tick();
  assert.equal(hc.cargo.length, 0, 'Hovercraft automatically unloaded cargo upon reaching shore');
  assert.ok(world.unitsOf('player').some(u => u.type === 'cheetah' && Math.hypot(u.x - hc.x, u.y - hc.y) < 8), 'embarked tank deployed on beach');
});
