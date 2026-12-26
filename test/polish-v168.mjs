// V168: #alertStrip 产线暂挂（⏸ PROD ON HOLD + ▶ RESUME）警报 & #hoverCard EMP/铁幕/暂挂高优战术标签
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { collectTacticalAlerts, buildHoverCardData } from '../src/render/ui.js';

const CJK = /[\u4e00-\u9fff]/;

test('V168: 排队产线被暂挂 ON HOLD 时在 #alertStrip 输出 prodOnHold 警报，恢复或空队列后消失', () => {
  const w = createSkirmish(16801, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  w.credits.player = 5000;
  // 空队列暂挂不应误报
  w.issueCommand('player', { type: 'toggleHoldProd', id: yard.id });
  assert.equal(collectTacticalAlerts(w, true).some(a => a.kind === 'prodOnHold'), false);

  // 排入建造队列后，暂挂中的建造厂应立即触发 prodOnHold 警报
  w.issueCommand('player', { type: 'produce', item: 'power', n: 1 });
  const alEn = collectTacticalAlerts(w, true).find(a => a.kind === 'prodOnHold');
  const alZh = collectTacticalAlerts(w, false).find(a => a.kind === 'prodOnHold');
  assert.ok(alEn && alEn.label === 'PROD ON HOLD ×1' && alEn.tab === 'buildings');
  assert.ok(alZh && alZh.label === '产线暂挂 ×1');
  assert.equal(CJK.test(`${alEn.label} ${alEn.sub}`), false);

  // 一键恢复（toggleHoldProd）后警报立即消除
  w.issueCommand('player', { type: 'toggleHoldProd', ids: alEn.ids });
  assert.equal(collectTacticalAlerts(w, true).some(a => a.kind === 'prodOnHold'), false);
});

test('V168: buildHoverCardData 高优展示单位/建筑 ⚡EMP 倒计时、🛡铁幕减伤倒计时与己方 ⏸ On Hold（绝不被 slice(0,4) 截断）', () => {
  const w = createSkirmish(16802, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const tank = w.addUnit('player', 'titan', yard.x + 3, yard.y);
  tank.level = 2; // 满老兵+重甲+火力+克制标签，验证紧急状态标签不会被截断
  tank.stun = Math.round(TICK_RATE * 2.8);
  tank.ironCurtain = Math.round(TICK_RATE * 4.2);

  const hcEn = buildHoverCardData(w, tank, true);
  const hcZh = buildHoverCardData(w, tank, false);
  assert.ok(hcEn.tags.some(t => t.text === '⚡ EMP 3s' && t.warn));
  assert.ok(hcEn.tags.some(t => t.text === '🛡 Iron Curtain 5s (-70%)' && t.warn));
  assert.ok(hcZh.tags.some(t => t.text === '⚡ EMP 瘫痪 3s' && t.warn));
  assert.ok(hcZh.tags.some(t => t.text === '🛡 铁幕减伤 5s (-70%)' && t.warn));
  assert.equal(CJK.test(hcEn.tags.map(t => t.text).join(' ')), false);

  // 己方暂挂产线显示 ⏸ On Hold，而敌方暂挂不泄露迷雾隐私
  yard.prodPaused = true;
  assert.ok(buildHoverCardData(w, yard, true).tags.some(t => t.text === '⏸ On Hold'));
  const foeYard = w.buildingsOf('enemy')[0];
  foeYard.x = yard.x + 4;
  foeYard.y = yard.y;
  foeYard.prodPaused = true;
  w.tick();
  const foeCard = buildHoverCardData(w, foeYard, true);
  assert.ok(foeCard);
  assert.equal(foeCard.tags.some(t => t.text.includes('On Hold')), false, 'Enemy ON HOLD must remain fog-safe');
});
