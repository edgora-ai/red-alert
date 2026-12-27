// V178: 战报条/警报条/超武条悬停小地图十字雷达定位靶 + V175–V178 指挥官手册与全 EN 零中文回归门禁
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { resolveMinimapCoordBeacon } from '../src/render/minimap.js';
import { helpManualHtml } from '../src/i18nCatalog.js';

const CJK = /[\u4e00-\u9fff]/;

test('V178: resolveMinimapCoordBeacon 精确校验地图边界坐标并在 #battleTicker/#swTimers/#alertStrip 完整接线', () => {
  const w = createSkirmish(17801, 'plains', GAME_MODES.classic);
  assert.deepEqual(resolveMinimapCoordBeacon(w, { x: 24, y: 36, color: '#ffd85e' }), { x: 24, y: 36, color: '#ffd85e' });
  assert.equal(resolveMinimapCoordBeacon(w, { x: -2, y: 10 }), null);
  assert.equal(resolveMinimapCoordBeacon(w, { x: w.w + 5, y: 10 }), null);
  assert.equal(resolveMinimapCoordBeacon(w, null), null);

  const bindSrc = fs.readFileSync('src/render/hudBindings.js', 'utf8');
  assert.ok(bindSrc.includes('ui.el.battleTicker.onmouseover') && bindSrc.includes('ui.el.swTimers.onmouseover') && bindSrc.includes('ui.el.alertStrip.onmouseover'));
});

test('V178: Field Manual 同步 V175–V178 全特性且 EN 零中文残留', () => {
  const enManual = helpManualHtml('en');
  const zhManual = helpManualHtml('zh');
  assert.ok(enManual.includes('V73–V150') && /V(17[89]|1[89]\d|[2-9]\d\d)/.test(enManual));
  assert.ok(enManual.includes('Onboard Passenger Chips') && enManual.includes('radar crosshair beacons'));
  assert.equal(CJK.test(enManual), false, 'EN manual V178 has zero CJK');
  assert.ok(zhManual.includes('V100 黄金版') && zhManual.includes('V150 黄金里程碑') && /V(17[89]|1[89]\d|[2-9]\d\d)/.test(zhManual));
});
