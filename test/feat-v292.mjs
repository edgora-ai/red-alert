import test from 'node:test';
import assert from 'node:assert/strict';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('V292: Field Manual EN & ZH document V289-V292 AI Eco Evasion, Fuel Depot Ambush Rings & Esports Caster Telemetry with zero EN CJK', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(en.includes('V292'), 'EN manual updated to V292');
  assert.ok(en.includes('Harvesters, MCVs &amp; Engineers') || en.includes('Harvesters, MCVs & Engineers'), 'EN manual documents V289');
  assert.ok(en.includes('3D Amber Ambush Rings') && en.includes('Crimson Critical-Fuse Rings'), 'EN manual documents V290');
  assert.ok(en.includes('Esports Caster Bar') && en.includes('Captured Landmarks'), 'EN manual documents V291');
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'V292 EN manual has zero CJK leaks');

  assert.ok(zh.includes('V292'), 'ZH manual updated to V292');
  assert.ok(zh.includes('采矿车、基地车与工程兵') && zh.includes('3D 琥珀伏击引爆圈') && zh.includes('赛事播报条'));
});
