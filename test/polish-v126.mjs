import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { Input } from '../src/input/input.js';
import { setLang, locText } from '../src/i18n/i18n.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

function makeMockInput(world) {
  const inp = Object.create(Input.prototype);
  inp.world = world;
  const pings = [];
  inp.game = {
    selection: new Set(),
    userPlay: false,
    userCam: false,
    minimap: { pingFocus: (x, y, color) => pings.push({ x, y, color }) },
  };
  inp.cam = { x: 10, y: 10, dist: 24, yaw: 0 };
  inp.keys = new Set();
  inp.sound = { unlock: () => {}, play: () => {}, settings: { muted: false }, setSetting: () => {} };
  inp.selectedUnits = () => [...inp.game.selection].map(id => world.entities.get(id)).filter(e => e && !e.dead && e.kind === 'unit' && e.side === world.localSide);
  inp.selectedBuildings = () => [...inp.game.selection].map(id => world.entities.get(id)).filter(e => e && !e.dead && e.kind === 'building' && e.side === world.localSide);
  inp.updateCursorState = () => {};
  return { inp, pings };
}

test('V126: Alt+A/Y all-army, Shift+Alt+A/Shift+Y idle reserves, Alt+I all harvesters & Field Manual sync', () => {
  const w = createSkirmish(12601, 'plains', GAME_MODES.classic);
  for (const e of [...w.entities.values()]) {
    if (e.kind === 'unit') w.entities.delete(e.id);
  }
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const busyTank = w.addUnit('player', 'cheetah', yard.x + 2, yard.y + 2);
  busyTank.order = { type: 'patrol', x: yard.x + 8, y: yard.y + 2 };
  const idleTank = w.addUnit('player', 'cheetah', yard.x + 3, yard.y + 3);
  idleTank.order = { type: 'idle' };
  const harv1 = w.addUnit('player', 'harvester', yard.x + 1, yard.y + 4);
  const harv2 = w.addUnit('player', 'harvester', yard.x + 2, yard.y + 4);

  const { inp, pings } = makeMockInput(w);

  // Alt+A selects ALL armed units (excludes harvesters)
  inp.onKey({ key: 'a', code: 'KeyA', altKey: true, preventDefault() {} }, true);
  assert.deepEqual([...inp.game.selection].sort((a, b) => a - b), [busyTank.id, idleTank.id].sort((a, b) => a - b));

  // Second rapid Alt+A pans camera to centroid and fires minimap focus ping
  inp.onKey({ key: 'a', code: 'KeyA', altKey: true, preventDefault() {} }, true);
  assert.equal(pings.length, 1);

  // Shift+Y selects ONLY idle combat reserves (leaves patrolling busyTank alone!)
  inp.onKey({ key: 'y', code: 'KeyY', shiftKey: true, preventDefault() {} }, true);
  assert.deepEqual([...inp.game.selection], [idleTank.id]);

  // Alt+I selects ALL harvesters
  inp.onKey({ key: 'i', code: 'KeyI', altKey: true, preventDefault() {} }, true);
  assert.deepEqual([...inp.game.selection].sort((a, b) => a - b), [harv1.id, harv2.id].sort((a, b) => a - b));

  // EN Field Manual & toast zero-CJK check
  setLang('en');
  try {
    const enHtml = helpManualHtml('en');
    assert.ok(!HAS_CJK.test(enHtml), 'EN Field Manual must have zero CJK');
    assert.ok(enHtml.includes('Emergency Grid Load-Shed'), 'EN manual documents V123');
    assert.ok(enHtml.includes('Shift+Right-Click'), 'EN manual documents V124');
    assert.ok(enHtml.includes('Minimap Order Vectors'), 'EN manual documents V125');
    assert.ok(enHtml.includes('Alt+A'), 'EN manual documents V126');
    for (const s of [
      '⚔ 已全选全部 4 支作战单位（再按聚焦主力）',
      '⚔ 已全选 2 支空闲待命作战单位',
      'ℹ 当前无空闲作战部队待命',
    ]) {
      const tr = locText(s);
      assert.ok(!HAS_CJK.test(tr), `EN leak for "${s}" -> "${tr}"`);
    }
  } finally {
    setLang('zh');
  }
  const zhHtml = helpManualHtml('zh');
  assert.ok(zhHtml.includes('紧急减载') && zhHtml.includes('批量撤单') && zhHtml.includes('作战航线') && zhHtml.includes('Alt+A'));
});
