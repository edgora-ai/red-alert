import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { Input } from '../src/input/input.js';
import { setLang, locText } from '../src/i18n/i18n.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

test('V117: cmdRepairAll starts base-wide repair on all damaged structures, toggles off cleanly, and ignores full HP', () => {
  const w = createSkirmish(11701, 'plains', GAME_MODES.classic);
  const blds = w.buildingsOf('player');
  assert.ok(blds.length >= 2);
  // All at full HP -> returns false
  assert.equal(w.issueCommand('player', { type: 'repairAll' }), false);

  // Damage 2 structures, leave 1 full HP
  blds[0].hp = Math.round(blds[0].maxHp * 0.5);
  blds[1].hp = Math.round(blds[1].maxHp * 0.6);
  const okOn = w.issueCommand('player', { type: 'repairAll' });
  assert.equal(okOn, true);
  assert.equal(blds[0].repairSelf, true);
  assert.equal(blds[1].repairSelf, true);
  if (blds[2]) assert.ok(!blds[2].repairSelf, 'full-HP building stays untouched');
  assert.ok(w.events.some(e => e.type === 'repair' && e.on === true));

  // Calling again when all damaged are already repairing pauses them all
  const okOff = w.issueCommand('player', { type: 'repairAll' });
  assert.equal(okOff, true);
  assert.equal(blds[0].repairSelf, false);
  assert.equal(blds[1].repairSelf, false);

  // EN translations have zero CJK
  setLang('en');
  try {
    const mOn = locText('🔧 已启动 2 座受损建筑全基地同步抢修');
    const mOff = locText('🔧 已暂停全基地建筑同步维修');
    assert.ok(!HAS_CJK.test(mOn) && mOn.includes('2'), `EN start repairAll: ${mOn}`);
    assert.ok(!HAS_CJK.test(mOff), `EN pause repairAll: ${mOff}`);
  } finally {
    setLang('zh');
  }
});

test('V117: Alt+Shift+R triggers base-wide repairAll and Shift+Alt+F selects all producers for unified rally', () => {
  const w = createSkirmish(11702, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const rax = w.addBuilding('player', 'barracks', yard.tx + 5, yard.ty);
  const fac = w.addBuilding('player', 'factory', yard.tx + 5, yard.ty + 3);
  yard.hp = Math.round(yard.maxHp * 0.4);

  const inp = Object.create(Input.prototype);
  inp.world = w;
  inp.game = { selection: new Set(), userPlay: false };
  inp.keys = new Set();
  inp.sound = { play() {}, unlock() {} };
  inp.selectedUnits = () => [];
  inp.selectedBuildings = () => [];
  inp.updateCursorState = () => {};

  // Alt+Shift+R triggers repairAll
  inp.onKey({ key: 'R', code: 'KeyR', altKey: true, shiftKey: true, preventDefault() {} }, true);
  assert.equal(yard.repairSelf, true, 'Alt+Shift+R activates base-wide repair');

  // Shift+Alt+F selects all Barracks + War Factories
  inp.onKey({ key: 'F', code: 'KeyF', altKey: true, shiftKey: true, preventDefault() {} }, true);
  assert.ok(inp.game.selection.has(rax.id) && inp.game.selection.has(fac.id), 'Shift+Alt+F selects all production buildings');
  assert.ok(!inp.game.selection.has(yard.id), 'Construction Yard (non-unit producer) is not mixed into rally selection');
});
