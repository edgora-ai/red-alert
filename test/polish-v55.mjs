// V55 实玩体检精修自动化单测
// 覆盖：
// 1. 智能后勤副官（tickAutoMacro）低电强插保命电厂、自动落基核电、断矿优先抢补矿车
// 2. FloatingTextSystem 局部 4.2 格反堆叠上限（最多 2 条 + 自动垂直错峰防重叠）
// 3. 普通难度 AI 公平经济与首波缓冲梯度（easy < normal < hard 严格单调）

import assert from 'node:assert/strict';
import test from 'node:test';
import { createSkirmish } from '../src/sim/world.js';
import { DIFFS, BUILDINGS, UNITS } from '../src/config.js';
import { FloatingTextSystem } from '../src/render/floatingText.js';
import { collectProductionQueues } from '../src/render/ui.js';
import { computeCounterAdvisor } from '../src/render/tacticalUx.js';

test('V55-1 智能副官低电时强插电厂至建筑队列最前、自动落基核电，并在矿车全灭时优先抢补矿车', () => {
  const w = createSkirmish(5501, 'river');
  w.issueCommand('player', { type: 'setAutoMacro', enabled: true });

  // 制造严重缺电现场，同时给建造厂塞满非电厂排产（模拟玩家排了雷达/防御塔）
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  assert.ok(yard);
  w.addBuilding('player', 'barracks', yard.tx + 4, yard.ty);
  w.addBuilding('player', 'factory', yard.tx + 4, yard.ty + 3);
  w.addBuilding('player', 'radar', yard.tx - 4, yard.ty);
  w.addBuilding('player', 'laser', yard.tx - 4, yard.ty + 3);
  w.addBuilding('player', 'laser', yard.tx - 4, yard.ty + 5);
  yard.queue.push('laser', 'laser');
  w.credits.player = 3000;

  // 真实主循环推进 60 tick（2 秒），触发一次 tickAutoMacro 巡检
  for (let i = 0; i < 60; i++) w.tick();
  assert.equal(w.power.player.low, true, '测试场景应进入低电状态');
  assert.equal(yard.queue[0], 'power', '副官应将保命燃气电厂强插到建造厂队列最前（不坐等后面激光塔建完）');

  // 若核电站造好待放，副官应自动就近落基
  w.sides.player.placing = 'npower';
  const beforeN = w.buildingsOf('player').filter(b => b.type === 'npower').length;
  w.tickAutoMacro();
  const afterN = w.buildingsOf('player').filter(b => b.type === 'npower').length;
  assert.equal(afterN, beforeN + 1, '副官应自动就近落基就绪核电站');

  // 矿车全灭时即便战车工厂队列里排满坦克，副官也应插队优先抢补采矿车
  for (const h of w.unitsOf('player').filter(u => u.type === 'harvester')) h.dead = true;
  const fac = w.buildingsOf('player').find(b => b.type === 'factory');
  assert.ok(fac);
  fac.queue.push('cheetah', 'cheetah');
  w.credits.player = 2000;
  w.tickAutoMacro();
  assert.equal(fac.queue[0], 'harvester', '矿车全灭时副官应优先把采矿车插到战车工厂队列最前');
});

test('V55-2 战斗飘字系统局部 4.2 格内最多保留 2 条且自动垂直错峰，杜绝交火叠罗汉', () => {
  const ft = new FloatingTextSystem(null, 12);
  assert.equal(ft.spawnKind('flankCrit', 20, 1.0, 20, null, { force: true }), true);
  assert.equal(ft.spawnKind('shatterCrit', 20.5, 1.0, 20.2, null, { force: true }), true);
  assert.equal(ft.activeCount(), 2);

  // 同区域 2 条飘字必须错开垂直高度
  const active2 = ft.slots.filter(s => s.active);
  assert.ok(Math.abs(active2[0].y - active2[1].y) >= 0.6, '相邻两条战斗飘字必须自动垂直错峰');

  // 第 3 条进入同一战区时自动淘汰最旧一条，维持局部 ≤ 2 条不糊成一团
  ft.update(0.15, 22);
  assert.equal(ft.spawnKind('suppressed', 20.3, 1.0, 20.1, null, { force: true }), true);
  assert.equal(ft.activeCount(), 2, '局部战区同时活跃战术飘字上限应严格保持 ≤ 2 条');
});

test('V55-3 难度梯度单调、普通难度经济公平，且混合产线正确区分队首数量 headCount', () => {
  assert.ok(DIFFS.easy.trickle < DIFFS.normal.trickle && DIFFS.normal.trickle < DIFFS.hard.trickle);
  assert.ok(DIFFS.easy.waveCd0 > DIFFS.normal.waveCd0 && DIFFS.normal.waveCd0 > DIFFS.hard.waveCd0);
  assert.ok(DIFFS.normal.trickle <= 6 && DIFFS.normal.waveBase <= 5 && DIFFS.normal.waveGap >= 4500, '普通 AI 被动补贴与波次节奏应克制公平');
  assert.ok(BUILDINGS.power.cost > 0 && UNITS.harvester.cost > 0);

  // 混合队列（1 电厂 + 3 修理厂）时 headCount 必须为 1 而非误报 ×4
  const w = createSkirmish(5502, 'plains');
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  yard.queue = ['power', 'repair', 'repair', 'repair'];
  const rows = collectProductionQueues(w, false);
  assert.equal(rows[0].count, 4);
  assert.equal(rows[0].headCount, 1, '混合建造队列应准确区分队首数量避免误导显示 ×4');

  // FloatingTextSystem 全屏并发胶囊上限 ≤ 4
  const ft = new FloatingTextSystem(null, 12);
  for (let i = 0; i < 6; i++) {
    ft.update(0.05, 22);
    ft.spawnKind('flankCrit', 10 + i * 8, 1.0, 10, null, { force: true });
  }
  assert.ok(ft.activeCount() <= 4, '全屏同时活跃战术飘字胶囊上限应 ≤ 4');

  // 电力告急克制顾问必须动态显示 BUILDINGS.power.cost ($600)，不再误报旧版 $300
  w.power.player.low = true;
  const advZh = computeCounterAdvisor(w, 'player', { en: false });
  const advEn = computeCounterAdvisor(w, 'player', { en: true });
  assert.ok(advZh?.cta.includes(`$${BUILDINGS.power.cost}`), `低电顾问文案应显示真实造价 $${BUILDINGS.power.cost}: ${advZh?.cta}`);
  assert.ok(advEn?.cta.includes(`$${BUILDINGS.power.cost}`), `EN low-power advisor CTA should match $${BUILDINGS.power.cost}: ${advEn?.cta}`);
});
