// V58 第 1 轮回归单测：1280×720 笔记本响应适配 + 4v4 观战解说栏命名与防碰撞
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { createSkirmish } from '../src/sim/world.js';
import { presetSeats } from '../src/sim/roster.js';
import { GAME_MODES } from '../src/config.js';
import { collectCasterSummary, layoutTopLeftHud, layoutTopCenterHud } from '../src/render/ui.js';

test('V58-1 4v4 纯电脑观战解说栏输出规范队号（1 队联军 / TEAM 1），不再泄漏内部 player/enemy 字符串', () => {
  const seats = presetSeats(8, true, 'normal', true);
  const w = createSkirmish(5801, 'plains', GAME_MODES.classic, seats);
  assert.equal(w.observing, true);

  const zh = collectCasterSummary(w, false);
  assert.ok(zh && zh.left && zh.right);
  assert.equal(zh.left.name.includes('player'), false, `不应含内部字段: ${zh.left.name}`);
  assert.equal(zh.right.name.includes('enemy'), false, `不应含内部字段: ${zh.right.name}`);
  assert.equal(zh.left.name, '1 队联军');
  assert.equal(zh.right.name, '2 队联军');

  const en = collectCasterSummary(w, true);
  assert.equal(en.left.name, 'TEAM 1');
  assert.equal(en.right.name, 'TEAM 2');
});

test('V58-2 layoutTopLeftHud 与 layoutTopCenterHud 避让 #casterBar 与 720p #aimBanner 零重叠', () => {
  const mk = (id, w, h, hidden = false, top = '') => ({
    id, offsetWidth: w, offsetHeight: h, hidden,
    style: { top }, classList: { contains: () => false },
  });
  // 场景 A：4v4 观战 740px 解说栏开启，canvasWrap 1180px → leftEdge=220 < 388，EVA 应下推到 casterBar 下方
  const nodesSpec = {
    canvasWrap: { clientWidth: 1180 },
    casterBar: mk('casterBar', 740, 86, false, '10px'),
    evaComms: mk('evaComms', 368, 91, false),
  };
  const topsSpec = layoutTopLeftHud({ getElementById: id => nodesSpec[id] || null });
  assert.ok(topsSpec.evaComms >= 104, `观战态 EVA 应排在 casterBar 下方零碰撞: ${JSON.stringify(topsSpec)}`);

  // 场景 B：1280×720 窄画布 (1022px) + 460px 选址条 #aimBanner → leftEdge=281 < 388，EVA 应避让到下方
  const nodes720 = {
    canvasWrap: { clientWidth: 1022 },
    aimBanner: mk('aimBanner', 460, 44, false, '12px'),
    evaComms: mk('evaComms', 368, 109, false),
  };
  const tops720 = layoutTopLeftHud({ getElementById: id => nodes720[id] || null });
  assert.ok(tops720.evaComms >= 64, `720p 窄屏选址条开启时 EVA 应避让到下方: ${JSON.stringify(tops720)}`);

  // 场景 C：观战/回放模式 #casterBar 与 #dramaBanner 同屏时，layoutTopCenterHud 将 #dramaBanner 下推至 #casterBar 下方零重叠
  const nodesCenter = {
    casterBar: mk('casterBar', 740, 85, false, '10px'),
    dramaBanner: mk('dramaBanner', 310, 52, false),
  };
  const topsCenter = layoutTopCenterHud({ getElementById: id => nodesCenter[id] || null });
  assert.ok(topsCenter.dramaBanner >= 103, `观战态 #dramaBanner 应避让到 #casterBar 下方: ${JSON.stringify(topsCenter)}`);
});

test('V58-3 1280×720 大厅与指挥坞响应式 CSS 规则完整就绪', () => {
  const dep = fs.readFileSync(new URL('../css/deployment.css', import.meta.url), 'utf8');
  const bat = fs.readFileSync(new URL('../css/battle.css', import.meta.url), 'utf8');
  assert.ok(dep.includes('@media (max-height: 760px)'), 'deployment.css 需包含 720p 高度紧凑适配');
  assert.ok(bat.includes('@media (max-width: 1366px)') && bat.includes('max-width: calc(100% - 16px)'), 'battle.css 需包含 1280×720 指挥坞防溢出适配');
});
