import test from 'node:test';
import assert from 'node:assert/strict';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('V280: Field Manual EN & ZH document V277-V280 Ore-Transfer Beams, Auto-Evac Bunkers & 1-click Auto-Mine with zero EN CJK', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(en.includes('V280'), 'EN manual updated to V280');
  assert.ok(en.includes('3D Golden Ore-Transfer Beams'), 'EN manual documents V277');
  assert.ok(en.includes('Emergency Breach Evacuation'), 'EN manual documents V278');
  assert.ok(en.includes('⛏ MINE') && en.includes('[Shift+Alt+B]'), 'EN manual documents V279');
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'V280 EN manual has zero CJK leaks');

  assert.ok(zh.includes('V280'), 'ZH manual updated to V280');
  assert.ok(zh.includes('3D 金晶输送光束') && zh.includes('自动紧急撤离') && zh.includes('⛏ 采矿') && zh.includes('[Shift+Alt+B]'));
});
