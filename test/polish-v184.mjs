// V184: 战术狂热 ([T]) 与超级武器 ([V] 天基离子炮 / 战术核导弹) 军工悬停卡片 + EN 零中文门禁
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { buildSurgeTooltipHtml, buildSuperweaponTooltipHtml } from '../src/render/ui.js';

const CJK = /[\u4e00-\u9fff]/;

test('V184: buildSurgeTooltipHtml 精准反映充能/就绪/爆发倒计时与 +22% 急救 / +$400 真实效果，EN 零中文', () => {
  const w = createSkirmish(18401, 'plains', GAME_MODES.classic);
  w.rewards.surge = 64;
  const chgEn = buildSurgeTooltipHtml(w, 'T', true);
  assert.ok(chgEn.includes('64%') && chgEn.includes('+$400') && chgEn.includes('Heal +22%'));
  assert.equal(CJK.test(chgEn), false);

  w.rewards.surge = 100;
  const readyEn = buildSurgeTooltipHtml(w, 'T', true);
  assert.ok(readyEn.includes('READY') && readyEn.includes('[T]'));

  w.rewards.surge = 0;
  w.rewards.surgeActiveUntil = w.tickCount + TICK_RATE * 7;
  const actEn = buildSurgeTooltipHtml(w, 'T', true);
  const actZh = buildSurgeTooltipHtml(w, 'T', false);
  assert.ok(actEn.includes('SURGE ACTIVE: 7s') && actZh.includes('狂热爆发中：剩余 7s'));
  assert.equal(CJK.test(actEn), false);
});

test('V184: buildSuperweaponTooltipHtml 区分蓝军离子炮与红军核弹辐射、识别卫星站 -20% 冷却，EN 零中文', () => {
  const w = createSkirmish(18402, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  w.superCd.player = 0;
  const ionEn = buildSuperweaponTooltipHtml(w, 'V', true);
  assert.ok(ionEn.includes('ION CANNON') && ionEn.includes('DMG 950') && ionEn.includes('CD 180s') && ionEn.includes('READY'));
  assert.equal(CJK.test(ionEn), false);

  // 占领科技卫星站 -> CD 144s (-20%)，并测试红军战术核弹充能态
  w.addBuilding('player', 'uplink', yard.x + 5, yard.y);
  w.sides.player.faction = 'enemy';
  w.superCd.player = 65 * TICK_RATE;
  const nukeEn = buildSuperweaponTooltipHtml(w, 'V', true);
  const nukeZh = buildSuperweaponTooltipHtml(w, 'V', false);
  assert.ok(nukeEn.includes('TACTICAL NUKE') && nukeEn.includes('CD 144s (-20%)') && nukeEn.includes('01:05'));
  assert.ok(nukeZh.includes('战术核导弹') && nukeZh.includes('01:05'));
  assert.equal(CJK.test(nukeEn), false);
});
