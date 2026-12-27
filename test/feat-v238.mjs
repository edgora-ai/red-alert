import test from 'node:test';
import assert from 'node:assert/strict';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('V238: Field Manual EN & ZH document V235-V238 systems with zero EN CJK leaks', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(/V2\d\d/.test(en), 'EN manual updated to V238+');
  assert.ok(en.includes('Live Bridge Integrity'), 'EN manual documents V235 minimap bridge states');
  assert.ok(en.includes('Crimson 3D Turret Kill-Zone Ring') && en.includes('Under Enemy Fire'), 'EN manual documents V236 placement threat warnings');
  assert.ok(en.includes('3D Gold Ore Bed Proportionally') && en.includes('Alt+M'), 'EN manual documents V237 ore bed fill & Alt+M');
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'V238 EN manual has zero CJK leaks');

  assert.ok(/V2\d\d/.test(zh), 'ZH manual updated to V238+');
  assert.ok(zh.includes('跨河大桥实时状态') && zh.includes('敌塔红色 3D 火力网') && zh.includes('Alt+M'));
});
