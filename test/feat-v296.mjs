import test from 'node:test';
import assert from 'node:assert/strict';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('V296: Field Manual EN & ZH document V293-V296 Ace Bar Quick-Cast Ults, 3D Hero Ult Crests & Autonomous Bridge Repair with zero EN CJK', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(en.includes('V296'), 'EN manual updated to V296');
  assert.ok(en.includes('⚡ Quick-Cast') && en.includes('Ace Squad Bar'), 'EN manual documents V293');
  assert.ok(en.includes('3D Royal Diamond Ult Crest Halo'), 'EN manual documents V294');
  assert.ok(en.includes('Bridge Repair Hut') && en.includes('restore the crossing'), 'EN manual documents V295');
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'V296 EN manual has zero CJK leaks');

  assert.ok(zh.includes('V296'), 'ZH manual updated to V296');
  assert.ok(zh.includes('⚡ 释放钮') && zh.includes('3D 皇家双菱大招纹章光环') && zh.includes('自动前去抢修重建'));
});
