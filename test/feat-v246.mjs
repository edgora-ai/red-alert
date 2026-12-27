import test from 'node:test';
import assert from 'node:assert/strict';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('V246: Field Manual EN & ZH document V243-V246 systems with zero EN CJK leaks', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(/V2\d\d/.test(en), 'EN manual updated to V246+');
  assert.ok(en.includes('Alt+N') && en.includes('Turret Focus-Fire'), 'EN manual documents V243 Alt+N AA scramble');
  assert.ok(en.includes('3D Crimson-Obsidian Energy Shell') && en.includes('3D Stabilizer Lock Pads'), 'EN manual documents V244 Iron Curtain shell & Siege pads');
  assert.ok(en.includes('scrambles SAM'), 'EN manual documents V245 smart AI AA scramble');
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'V246 EN manual has zero CJK leaks');

  assert.ok(/V2\d\d/.test(zh), 'ZH manual updated to V246+');
  assert.ok(zh.includes('Alt+N') && zh.includes('3D 暗红黑耀能量罩') && zh.includes('紧急拦截'));
});
