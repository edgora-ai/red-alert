import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, BUILDINGS } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { Input } from '../src/input/input.js';
import { setLang, locText } from '../src/i18n/i18n.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

function makeMockInput(world) {
  const inp = Object.create(Input.prototype);
  inp.world = world;
  inp.game = { selection: new Set(), userPlay: false, userCam: false };
  inp.cam = { x: 10, y: 10, dist: 24, yaw: 0 };
  inp.keys = new Set();
  inp.sound = { unlock: () => {}, play: () => {}, settings: { muted: false }, setSetting: () => {} };
  inp.selectedUnits = () => [...inp.game.selection].map(id => world.entities.get(id)).filter(e => e && !e.dead && e.kind === 'unit' && e.side === world.localSide);
  inp.selectedBuildings = () => [...inp.game.selection].map(id => world.entities.get(id)).filter(e => e && !e.dead && e.kind === 'building' && e.side === world.localSide);
  inp.updateCursorState = () => {};
  return inp;
}

test('V129: bulk sell sells all selected non-yard structures safely & last Construction Yard requires double-tap confirm', () => {
  const w = createSkirmish(12901, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const l1 = w.addBuilding('player', 'laser', yard.tx + 4, yard.ty);
  const l2 = w.addBuilding('player', 'laser', yard.tx + 4, yard.ty + 2);
  const l3 = w.addBuilding('player', 'laser', yard.tx + 4, yard.ty + 4);
  const inp = makeMockInput(w);

  // Mixed selection (Yard + 3 Laser Turrets):
  // P0-C universal double-tap confirm: 1st [X] warns and sells NOTHING; 2nd [X] within 2.5s sells all 3 lasers and PROTECTS the Yard!
  const c0 = w.credits.player;
  inp.game.selection = new Set([yard.id, l1.id, l2.id, l3.id]);
  inp.onKey({ key: 'x', code: 'KeyX', preventDefault() {} }, true);
  assert.ok(!l1.dead && !l2.dead && !l3.dead && !yard.dead, '1st [X] warns before bulk selling non-yard buildings');
  assert.ok(w.messages.some(m => m.text.includes('批量变卖 3 座建筑')), '1st [X] shows bulk sell confirmation prompt');

  inp.onKey({ key: 'x', code: 'KeyX', preventDefault() {} }, true);
  assert.equal(l1.dead, true, 'laser 1 sold on confirmed 2nd [X]');
  assert.equal(l2.dead, true, 'laser 2 sold on confirmed 2nd [X]');
  assert.equal(l3.dead, true, 'laser 3 sold on confirmed 2nd [X]');
  assert.ok(!yard.dead, 'Construction Yard protected during mixed bulk sell');
  assert.equal(w.credits.player, c0 + Math.floor(BUILDINGS.laser.cost / 2) * 3, 'full 50% refund for all 3 turrets');
  assert.equal(inp.game.selection.has(yard.id), true);

  // Selecting the LAST Construction Yard alone: 1st [X] warns and DOES NOT sell; 2nd [X] within 2.5s confirms sell!
  inp.game.selection = new Set([yard.id]);
  inp.onKey({ key: 'x', code: 'KeyX', preventDefault() {} }, true);
  assert.ok(!yard.dead, 'first [X] must NOT sell last Construction Yard');
  assert.ok(w.messages.some(m => m.text.includes('最后一座建造厂')));

  inp.onKey({ key: 'x', code: 'KeyX', preventDefault() {} }, true);
  assert.equal(yard.dead, true, 'second [X] within 2.5s confirms selling last Construction Yard');

  // EN zero-CJK translations
  setLang('en');
  try {
    const m1 = locText('💰 已批量回收 3 座建筑（+$1050）');
    const m2 = locText('⚠ 确定变卖最后一座建造厂？2.5s 内再按一次变卖键确认（或按 D 打包为 MCV）');
    assert.ok(!HAS_CJK.test(m1) && m1.includes('3') && m1.includes('$1050'), `EN bulk sell: ${m1}`);
    assert.ok(!HAS_CJK.test(m2) && m2.includes('LAST Construction Yard'), `EN yard guard: ${m2}`);
  } finally {
    setLang('zh');
  }
});
