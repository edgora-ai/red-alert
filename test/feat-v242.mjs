import test from 'node:test';
import assert from 'node:assert/strict';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('V242: Field Manual EN & ZH document V239-V242 systems with zero EN CJK leaks', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(/V2\d\d/.test(en), 'EN manual updated to V242+');
  assert.ok(en.includes('Superweapon Silo Beacons'), 'EN manual documents V239 minimap superweapon beacons');
  assert.ok(en.includes('3D Burning Napalm Ground Patches'), 'EN manual documents V240 napalm burning patches');
  assert.ok(en.includes('Alt+K') && en.includes('Tier-3 Apex &amp; Hero Strike Force'), 'EN manual documents V241 Alt+K apex macro');
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'V242 EN manual has zero CJK leaks');

  assert.ok(/V2\d\d/.test(zh), 'ZH manual updated to V242+');
  assert.ok(zh.includes('超级武器充能/就绪设施脉冲信标') && zh.includes('持续 3D 凝固汽油燃烧火区') && zh.includes('Alt+K'));
});
