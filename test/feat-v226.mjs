import test from 'node:test';
import assert from 'node:assert/strict';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('V226: Field Manual EN & ZH document V223-V226 systems with zero EN CJK leaks', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(/V2\d\d/.test(en), 'EN manual updated to V226+');
  assert.ok(en.includes('Phosphor Radar Wedge'), 'EN manual documents V223 phosphor radar sweep');
  assert.ok(en.includes('3D Ground Concussion Dust Rings'), 'EN manual documents V224 heavy muzzle concussion');
  assert.ok(en.includes('Alt+B') && en.includes('Construction Yards'), 'EN manual documents V225 Alt+B Yard cycle');
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'V226 EN manual has zero CJK leaks');

  assert.ok(/V2\d\d/.test(zh), 'ZH manual updated to V226+');
  assert.ok(zh.includes('磷光余辉扇扫') && zh.includes('3D 震尘冲击环') && zh.includes('Alt+B'));
});
