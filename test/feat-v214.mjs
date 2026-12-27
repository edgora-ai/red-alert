import test from 'node:test';
import assert from 'node:assert/strict';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('V214: Field Manual EN & ZH document V211-V214 systems with zero EN CJK leaks', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(/V2\d\d/.test(en), 'EN manual updated to V214+');
  assert.ok(en.includes('Field Command Aura'), 'EN manual documents V211 Ace Aura');
  assert.ok(en.includes('Overdrive Crates'), 'EN manual documents V212 Jackpot Crates');
  assert.ok(en.includes('High-Value Kill-Feed'), 'EN manual documents V213 Kill-Feed');
  assert.ok(en.includes('Flank-Arc Preview'), 'EN manual documents V213 Flank-Arc Preview');
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'V214+ EN manual has zero CJK leaks');

  assert.ok(/V2\d\d/.test(zh), 'ZH manual updated to V214+');
  assert.ok(zh.includes('战地指挥光环') && zh.includes('高价值战报微胶囊') && zh.includes('包抄弧阵预瞄线'));
});
