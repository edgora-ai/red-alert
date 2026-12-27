import test from 'node:test';
import assert from 'node:assert/strict';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('V284: Field Manual EN & ZH document V281-V284 Superweapon Ready Alert, 3D Self-Repair Scan Halos & Autonomous Engineers with zero EN CJK', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(en.includes('V284'), 'EN manual updated to V284');
  assert.ok(en.includes('Superweapon Ready') && en.includes('⚡ ARM'), 'EN manual documents V281');
  assert.ok(en.includes('3D Emerald Holographic Scan Halo'), 'EN manual documents V282');
  assert.ok(en.includes('autonomously field-weld') && en.includes('disarm detected enemy mines'), 'EN manual documents V283');
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'V284 EN manual has zero CJK leaks');

  assert.ok(zh.includes('V284'), 'ZH manual updated to V284');
  assert.ok(zh.includes('超武就绪警报') && zh.includes('3D 翡翠全息扫描光环') && zh.includes('自动免费焊修'));
});
