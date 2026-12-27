import test from 'node:test';
import assert from 'node:assert/strict';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('V272: Field Manual EN & ZH document V269-V272 smart MCV deploy, burning airframes & theater KPI with zero EN CJK', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(en.includes('V272'), 'EN manual updated to V272');
  assert.ok(en.includes('MCV [D]') && en.includes('Repair Bay'), 'EN manual documents V269');
  assert.ok(en.includes('mid-air engine fire'), 'EN manual documents V270');
  assert.ok(en.includes('Theater Control KPI Footer'), 'EN manual documents V271');
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'V272 EN manual has zero CJK leaks');

  assert.ok(zh.includes('V272'), 'ZH manual updated to V272');
  assert.ok(zh.includes('贴合最近合法 3×3 地基') && zh.includes('双发黑烟') && zh.includes('战区掌控 KPI 汇总条'));
});
