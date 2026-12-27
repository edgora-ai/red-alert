import test from 'node:test';
import assert from 'node:assert/strict';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('V276: Field Manual EN & ZH document V273-V276 Engineer beams, Shift+Alt+E/S macros & Debrief Insights with zero EN CJK', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(en.includes('V276'), 'EN manual updated to V276');
  assert.ok(en.includes('3D Operation Beams') && en.includes('Field Repair') && en.includes('Vehicle Hijack'), 'EN manual documents V273');
  assert.ok(en.includes('[Shift+Alt+E]') && en.includes('[Shift+Alt+S]'), 'EN manual documents V274');
  assert.ok(en.includes('Strategic Insights &amp; Coaching Strip') || en.includes('Strategic Insights & Coaching Strip'), 'EN manual documents V275');
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'V276 EN manual has zero CJK leaks');

  assert.ok(zh.includes('V276'), 'ZH manual updated to V276');
  assert.ok(zh.includes('3D 工程作业光束') && zh.includes('[Shift+Alt+E]') && zh.includes('[Shift+Alt+S]') && zh.includes('战略复盘洞察'));
});
