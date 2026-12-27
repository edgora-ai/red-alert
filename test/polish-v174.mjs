// V174: 战术小地图同步 HUD 悬停金色雷达信标 + Shift 多段排队航线 & 两栖抢滩向量 + V171–V174 手册回归门禁
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { collectMinimapOrderVectors, collectMinimapHoverBeacons } from '../src/ui/minimap.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

const CJK = /[\u4e00-\u9fff]/;

test('V174: collectMinimapOrderVectors 完整覆盖两栖抢滩 unloadAt 金色向量与 Shift 多段排队路点', () => {
  const w = createSkirmish(17401, 'river', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const hc = w.addUnit('player', 'hovercraft', yard.x + 2, yard.y);
  hc.order = { type: 'unloadAt', x: yard.x + 12, y: yard.y + 8 };

  const vecs = collectMinimapOrderVectors(w, new Set([hc.id]));
  assert.equal(vecs.length, 1);
  assert.equal(vecs[0].type, 'unloadAt');
  assert.equal(vecs[0].color, '#ffd166');
  assert.equal(vecs[0].queued, false);

  // Shift 多段排队路点（move -> attackmove）应顺序串联出 2 段航线
  const tank = w.addUnit('player', 'cheetah', yard.x + 3, yard.y + 2);
  tank.order = { type: 'move', x: yard.x + 10, y: yard.y + 2 };
  tank.oq = [{ type: 'attackmove', x: yard.x + 18, y: yard.y + 10 }];
  const multi = collectMinimapOrderVectors(w, new Set([tank.id]));
  assert.equal(multi.length, 2);
  assert.equal(multi[0].type, 'move');
  assert.equal(multi[0].queued, false);
  assert.equal(multi[1].type, 'attackmove');
  assert.equal(multi[1].queued, true);
  assert.equal(multi[1].x0, yard.x + 10);
  assert.equal(multi[1].y0, yard.y + 2);
});

test('V174: collectMinimapHoverBeacons 严守战争迷雾同步投射己方建筑/单位悬停金色雷达信标，且手册 V174 同步 EN 零中文', () => {
  const w = createSkirmish(17402, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const hero = w.addUnit('player', 'vanguard', yard.x + 4, yard.y);
  const foeYard = w.buildingsOf('enemy')[0];
  w.tick();

  const beacons = collectMinimapHoverBeacons(w, new Set([yard.id, hero.id, foeYard.id]));
  assert.ok(beacons.some(b => b.id === yard.id && b.isBuilding === true));
  assert.ok(beacons.some(b => b.id === hero.id && b.isBuilding === false));
  assert.equal(beacons.some(b => b.id === foeYard.id), false, 'Fogged enemy structure must not leak hover beacon');

  const enManual = helpManualHtml('en');
  const zhManual = helpManualHtml('zh');
  assert.ok(enManual.includes('V73–V150') && /V(17[4-9]|1[89]\d|[2-9]\d\d)/.test(enManual));
  assert.ok(enManual.includes('HUD Hover Golden Beacons') && enManual.includes('Shift-Queued Waypoint'));
  assert.equal(CJK.test(enManual), false, 'EN manual V174 has zero CJK');
  assert.ok(zhManual.includes('V100 黄金版') && zhManual.includes('V150 黄金里程碑') && /V(17[4-9]|1[89]\d|[2-9]\d\d)/.test(zhManual));
});
