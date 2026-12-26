// V169: [F6] 交互式阵营科技树全节点实时属性与有效造时悬停卡片 + 右边缘智能左翻避让定位
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { buildItemTooltipHtml, computeTooltipPosition } from '../src/render/ui.js';
import { buildTechTreeHtml, getFactionTechTree } from '../src/render/techTree.js';

const CJK = /[\u4e00-\u9fff]/;

test('V169: buildItemTooltipHtml 完整覆盖蓝/红双阵营科技树全部节点且含实时有效造时、零 EN 中文残留', () => {
  const w = createSkirmish(16901, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  w.addBuilding('player', 'power', yard.x + 4, yard.y);
  w.addBuilding('player', 'factory', yard.x + 7, yard.y);
  w.addBuilding('player', 'factory', yard.x + 7, yard.y + 4);
  w.tick();

  // 双战车工厂下悬停光棱坦克应实时显示 1.35× 并行加速后的有效建造秒数
  const prismEn = buildItemTooltipHtml(w, 'prism', true, 'player');
  assert.ok(prismEn.includes('Prism Tank'), 'EN title rendered');
  assert.ok(prismEn.includes('⚡×1.35'), 'Live multi-factory build speed reflected in tooltip');
  assert.equal(CJK.test(prismEn), false, 'EN prism tooltip has zero CJK');

  // 大厅模式（world === null）悬停红军战车工厂应展示红军可产列表且无异常
  const sovFacEn = buildItemTooltipHtml(null, 'factory', true, 'enemy');
  assert.ok(sovFacEn.includes('War Factory') && sovFacEn.includes('Apocalypse'));
  assert.equal(CJK.test(sovFacEn), false);

  // 逐一校验双阵营科技树所有节点均能安全生成 EN 零中文 + ZH 提示 HTML
  for (const faction of ['player', 'enemy']) {
    const cols = getFactionTechTree(faction, w, 'player');
    for (const col of cols) {
      for (const n of col.nodes) {
        const htmlEn = buildItemTooltipHtml(w, n.id, true, faction);
        const htmlZh = buildItemTooltipHtml(w, n.id, false, faction);
        assert.ok(htmlEn.includes('tt-head') && htmlZh.includes('tt-head'), `Node ${n.id} tooltip renders`);
        assert.equal(CJK.test(htmlEn), false, `EN tooltip for ${n.id} (${faction}) has zero CJK`);
      }
    }
  }

  // 科技树底栏提示同步告知悬停特性
  const ttEn = buildTechTreeHtml({ faction: 'player', world: w, side: 'player', en: true });
  assert.ok(ttEn.includes('Hover any node'));
  assert.equal(CJK.test(ttEn), false);
});

test('V169: computeTooltipPosition 在视口右侧自动左翻防遮挡，且四边安全夹紧不越界', () => {
  // 左侧正常展开在指针右下方
  const leftPos = computeTooltipPosition(200, 180, 244, 180, 1280, 720);
  assert.equal(leftPos.x, 214);
  assert.equal(leftPos.y, 190);

  // 悬停 T3 右侧列（clientX = 1120）时自动左翻至指针左侧，绝不溢出 1280 视口
  const rightPos = computeTooltipPosition(1120, 620, 244, 180, 1280, 720);
  assert.ok(rightPos.x + 244 <= 1120, `Flips left of cursor (x=${rightPos.x})`);
  assert.ok(rightPos.x >= 12 && rightPos.y + 180 <= 720 - 12, 'Clamped safely inside 720p viewport');
});
