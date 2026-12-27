import test from 'node:test';
import assert from 'node:assert/strict';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('V288: Field Manual EN & ZH document V285-V288 Incoming Strike EVADE, 3D Surge Overdrive Auras & Surge-Ready pill with zero EN CJK', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(en.includes('V288'), 'EN manual updated to V288');
  assert.ok(en.includes('Inbound Strike') && en.includes('💨 EVADE'), 'EN manual documents V285');
  assert.ok(en.includes('3D Golden / Electric-Cyan Hexagonal Overdrive Auras'), 'EN manual documents V286');
  assert.ok(en.includes('🔥 SURGE'), 'EN manual documents V287');
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'V288 EN manual has zero CJK leaks');

  assert.ok(zh.includes('V288'), 'ZH manual updated to V288');
  assert.ok(zh.includes('💨 疏散') && zh.includes('3D 金焰 / 电青六角超频光环') && zh.includes('🔥 爆发'));
});
