import test from 'node:test';
import assert from 'node:assert/strict';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('V234: Field Manual EN & ZH document V231-V234 systems with zero EN CJK leaks', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(/V2\d\d/.test(en), 'EN manual updated to V234+');
  assert.ok(en.includes('3D Rotor/Thruster Downwash Dust Vortices'), 'EN manual documents V231 aircraft downwash');
  assert.ok(en.includes('3D Glowing Lime Fallout &amp; Electric-Cyan Ionized Aftermath Fields'), 'EN manual documents V232 superweapon aftermath');
  assert.ok(en.includes('3D Vector Stance Badges') && en.includes('Alt+L'), 'EN manual documents V233 stance badges & Alt+L landmarks');
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'V234 EN manual has zero CJK leaks');

  assert.ok(/V2\d\d/.test(zh), 'ZH manual updated to V234+');
  assert.ok(zh.includes('3D 旋翼下洗尘环') && zh.includes('3D 放射性荧光绿余辉场') && zh.includes('Alt+L'));
});
