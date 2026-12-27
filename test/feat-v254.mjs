import test from 'node:test';
import assert from 'node:assert/strict';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('V254: Field Manual EN & ZH document V251-V254 upgrade auras, minimap economy intel & Shift+Alt+I with zero EN CJK leaks', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(en.includes('V254'), 'EN manual updated to V254');
  assert.ok(en.includes('3D Scrap-Forge Gold Auras') && en.includes('3D Electric-Cyan Plasma Rings'), 'EN manual documents V251 auras');
  assert.ok(en.includes('Harvester SOS Distress Diamonds') && en.includes('Salvage Wreck Diamonds'), 'EN manual documents V252 minimap intel');
  assert.ok(en.includes('Shift+Alt+I'), 'EN manual documents V253 Shift+Alt+I harvester crisis macro');
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'V254 EN manual has zero CJK leaks');

  assert.ok(zh.includes('V254'), 'ZH manual updated to V254');
  assert.ok(zh.includes('3D 锻金改装光环') && zh.includes('受袭/残血矿车求救菱标') && zh.includes('Shift+Alt+I'));
});
