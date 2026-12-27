import test from 'node:test';
import assert from 'node:assert/strict';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('V222: Field Manual EN & ZH document V219-V222 systems with zero EN CJK leaks', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(/V2\d\d/.test(en), 'EN manual updated to V222+');
  assert.ok(en.includes('3D Air-Crash'), 'EN manual documents V219 aircraft banking & crash');
  assert.ok(en.includes('3D Photonic Relay Conduits'), 'EN manual documents V220 Prism relay & heal tethers');
  assert.ok(en.includes('Alt+C') && en.includes('Quick Attack-Move'), 'EN manual documents V221 Alt+C & Minimap Alt+RMB');
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'V222 EN manual has zero CJK leaks');

  assert.ok(/V2\d\d/.test(zh), 'ZH manual updated to V222+');
  assert.ok(zh.includes('螺旋着火坠毁轨道') && zh.includes('3D 串联光导网络') && zh.includes('Alt+C'));
});
