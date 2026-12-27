import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { Input } from '../src/input/input.js';
import { setLang } from '../src/i18n/i18n.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

test('V134: Shift+F9 triggers Quick-Load, F9 triggers Quick-Save, Lobby Roll Seed exists & Field Manual synced', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="rollSeedBtn"'), 'Lobby includes Roll Seed button');

  const w = createSkirmish(13401, 'plains', GAME_MODES.classic);
  const inp = Object.create(Input.prototype);
  let saved = 0, loaded = 0;
  inp.world = w;
  inp.game = {
    selection: new Set(),
    onQuickSave: () => { saved++; },
    onQuickLoad: () => { loaded++; },
  };
  inp.keys = new Set();
  inp.sound = { unlock: () => {}, play: () => {}, settings: { muted: false }, setSetting: () => {} };
  inp.selectedUnits = () => [];
  inp.selectedBuildings = () => [];
  inp.updateCursorState = () => {};

  inp.onKey({ key: 'F9', code: 'F9', shiftKey: false, preventDefault() {} }, true);
  assert.equal(saved, 1);
  assert.equal(loaded, 0);

  inp.onKey({ key: 'F9', code: 'F9', shiftKey: true, preventDefault() {} }, true);
  assert.equal(saved, 1);
  assert.equal(loaded, 1);

  setLang('en');
  try {
    const enHtml = helpManualHtml('en');
    assert.ok(!HAS_CJK.test(enHtml), 'EN Field Manual has zero CJK');
    assert.ok(enHtml.includes('Shift+F9') && enHtml.includes('Call Escort') && enHtml.includes('Return &amp; Deposit Ore'));
  } finally {
    setLang('zh');
  }
  const zhHtml = helpManualHtml('zh');
  assert.ok(zhHtml.includes('Shift+F9') && zhHtml.includes('呼叫护航') && zhHtml.includes('立即返厂卸矿'));
});
