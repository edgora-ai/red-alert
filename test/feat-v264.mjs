import test from 'node:test';
import assert from 'node:assert/strict';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('V264: Field Manual EN & ZH document V255-V264 ten-round tactical upgrades with zero EN CJK leaks', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(en.includes('V264'), 'EN manual updated to V264');
  assert.ok(en.includes('Harvester Under Fire') && en.includes('3D Molten Rings'), 'EN manual documents V255-V256');
  assert.ok(en.includes('Alt+J') && en.includes('3D Escort Tethers') && en.includes('3D Roof Warning Diamonds'), 'EN manual documents V257-V261');
  assert.ok(en.includes('Shatter Ready') && en.includes('AA / No AA') && en.includes('Armor-Shatter'), 'EN manual documents V262-V263');
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'V264 EN manual has zero CJK leaks');

  assert.ok(zh.includes('V264'), 'ZH manual updated to V264');
  assert.ok(zh.includes('矿车正遭袭击') && zh.includes('3D 熔裂碎弧') && zh.includes('Alt+J') && zh.includes('3D 菱形警示信标'));
});
