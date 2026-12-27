import test from 'node:test';
import assert from 'node:assert/strict';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('V250: Field Manual EN & ZH document V247-V250 milestone systems with zero EN CJK leaks', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(/V2\d\d/.test(en), 'EN manual updated to V250+');
  assert.ok(en.includes('Crimson 3D Stealth Ring') && en.includes('Vector Radar-Eye Alert Badge'), 'EN manual documents V247 stealth exposure');
  assert.ok(en.includes('3D Tactical Parachutes'), 'EN manual documents V248 parachute crate drops');
  assert.ok(en.includes('Alt+V') && en.includes('Engineer Corps'), 'EN manual documents V249 Alt+V Engineer Corps');
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'V250 EN manual has zero CJK leaks');

  assert.ok(/V2\d\d/.test(zh), 'ZH manual updated to V250+');
  assert.ok(zh.includes('3D 猩红雷达侦测眼告警') && zh.includes('3D 降落伞风摆空投着陆演出') && zh.includes('Alt+V'));
});
