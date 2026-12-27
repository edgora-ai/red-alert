import test from 'node:test';
import assert from 'node:assert/strict';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('V230: Field Manual EN & ZH document V227-V230 systems with zero EN CJK leaks', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(/V2\d\d/.test(en), 'EN manual updated to V230+');
  assert.ok(en.includes('Next-Wave Tactical Intel Badges'), 'EN manual documents V227 survival intel');
  assert.ok(en.includes('3D Turret Searchlights') && en.includes('3D Water Column Geysers'), 'EN manual documents V228 searchlights & water geysers');
  assert.ok(en.includes('Alt+T') && en.includes('3D Perimeter Coverage Rings'), 'EN manual documents V229 Alt+T turret coverage macro');
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'V230 EN manual has zero CJK leaks');

  assert.ok(/V2\d\d/.test(zh), 'ZH manual updated to V230+');
  assert.ok(zh.includes('下波战术情报微章') && zh.includes('3D 水柱间歇泉') && zh.includes('Alt+T'));
});
