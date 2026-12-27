import test from 'node:test';
import assert from 'node:assert/strict';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('V218: Field Manual EN & ZH document V215-V218 systems with zero EN CJK leaks', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(/V2\d\d/.test(en), 'EN manual updated to V218+');
  assert.ok(en.includes('Wanted Bounty Crosshairs'), 'EN manual documents V215 Wanted Bounty');
  assert.ok(en.includes('Nuclear Capacitor Spires'), 'EN manual documents V216 Superweapon Spires');
  assert.ok(en.includes('Alt+W') && en.includes('Battle-Front Hotspot Radar Rings'), 'EN manual documents V217 Peel-Wounded & Hotspots');
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'V218+ EN manual has zero CJK leaks');

  assert.ok(/V2\d\d/.test(zh), 'ZH manual updated to V218+');
  assert.ok(zh.includes('通缉悬赏瞄准环') && zh.includes('充能光柱') && zh.includes('Alt+W') && zh.includes('战区热点雷达脉冲环'));
});
