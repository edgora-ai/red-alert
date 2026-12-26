// V183: 底部指挥坞指挥官支援技 (F2/F3/F4) 与英雄终极技 ([W]) 即时军工参数悬停卡 + EN 零中文门禁
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, POWERS, TICK_RATE } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { buildCmdPowerTooltipHtml, buildHeroSkillTooltipHtml, computeTooltipPosition } from '../src/render/ui.js';

const CJK = /[\u4e00-\u9fff]/;

test('V183: buildCmdPowerTooltipHtml 覆盖全部 6 项蓝/红支援技，准确反映科技卫星站 -20% 冷却与 EN 零中文', () => {
  const w = createSkirmish(18301, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  w.powerCd.player.emp = 0;

  const empEn = buildCmdPowerTooltipHtml(w, POWERS.emp, true);
  assert.ok(empEn.includes('EMP') && empEn.includes('CD 90s') && empEn.includes('READY'));
  assert.equal(CJK.test(empEn), false);

  // 占领科技卫星站后，冷却应自动显示 -20%（90s -> 72s）
  w.addBuilding('player', 'uplink', yard.x + 5, yard.y);
  const empUp = buildCmdPowerTooltipHtml(w, POWERS.emp, true);
  assert.ok(empUp.includes('CD 72s (-20%)'));

  // 全部 6 项蓝/红军支援技 EN 零中文
  for (const p of Object.values(POWERS)) {
    const hEn = buildCmdPowerTooltipHtml(w, p, true);
    const hZh = buildCmdPowerTooltipHtml(w, p, false);
    assert.ok(hEn.includes('tt-head') && hZh.includes('tt-head'));
    assert.equal(CJK.test(hEn), false, `EN power tooltip for ${p.id} has zero CJK`);
  }
});

test('V183: buildHeroSkillTooltipHtml 覆盖全部 6 大英雄/旗舰终极技与就绪/冷却/瘫痪状态，EN 零中文', () => {
  const w = createSkirmish(18302, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  for (const type of ['titan', 'apoc', 'carrier', 'kirov', 'vanguard', 'volkov']) {
    const u = w.addUnit('player', type, yard.x + 4, yard.y);
    u.skillCd = 0;
    const readyEn = buildHeroSkillTooltipHtml(w, u, 'W', true);
    assert.ok(readyEn.includes('READY') && readyEn.includes('[W]'));
    assert.equal(CJK.test(readyEn), false, `EN hero skill tooltip for ${type} has zero CJK`);
  }
  const titan = w.unitsOf('player').find(u => u.type === 'titan');
  titan.stun = Math.round(TICK_RATE * 2.5);
  const stunEn = buildHeroSkillTooltipHtml(w, titan, 'W', true);
  assert.ok(stunEn.includes('EMP Stunned (3s)'));
  assert.equal(CJK.test(stunEn), false);

  // 悬停底部 #cmdDock 按钮时，#tooltip 自动上翻至 #cmdDock 顶缘上方 10px，绝不遮挡按钮本身
  const dockPos = computeTooltipPosition(600, 680, 244, 150, 1280, 720, 646);
  assert.ok(dockPos.y + 150 <= 636, `Dock tooltip floats strictly above #cmdDock (y=${dockPos.y})`);
  assert.ok(dockPos.x >= 12 && dockPos.x + 244 <= 1268, 'Dock tooltip horizontally clamped inside 720p');
});
