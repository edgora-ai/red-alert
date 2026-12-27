// V190: 普通/困难 AI 反渗透优先拦截敌方工程师与濒毁登陆艇陆地紧急抢滩卸载 + 战地手册 V190 同步
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, T } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { Commander } from '../src/sim/ai.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

const CJK = /[\u4e00-\u9fff]/;

test('V190: 普通/困难 AI 高优集火拦截逼近基地的敌方渗透工程师，且濒毁载兵气垫艇在陆地紧急卸载保兵（简单 AI 保持克制）', () => {
  const w = createSkirmish(19001, 'plains', GAME_MODES.classic);
  const foeYard = w.buildingsOf('enemy')[0];
  const aiHard = new Commander(w, 'enemy', 'hard');

  // 1) 敌方工程师逼近 AI 建造厂 → AI 守军高优转火拦截该工程师
  const rifleDef = w.addUnit('enemy', 'rifle', foeYard.x - 3, foeYard.y + 2);
  const tankDef = w.addUnit('enemy', 'tyrant', foeYard.x - 4, foeYard.y + 4);
  const saboteur = w.addUnit('player', 'engineer', foeYard.x - 6, foeYard.y + 2);
  aiHard.interceptSaboteursAndSaveTransports();
  assert.equal(rifleDef.order?.type, 'attack');
  assert.equal(rifleDef.targetId, saboteur.id, 'Anti-infantry defender intercepts approaching Engineer');
  assert.equal(tankDef.targetId, saboteur.id, 'Nearby defender assists Engineer intercept');

  // 2) AI 载兵气垫艇在陆地上受击跌破 45% 血量 → 紧急卸载保兵
  const hover = w.addUnit('enemy', 'hovercraft', foeYard.x - 5, foeYard.y + 6);
  const pax = w.addUnit('enemy', 'rifle', foeYard.x - 5, foeYard.y + 6);
  hover.cargo = [{ id: pax.id, type: 'rifle', hp: pax.hp, maxHp: pax.maxHp, weight: 1 }];
  w.entities.delete(pax.id);
  hover.hp = Math.round(hover.maxHp * 0.35);
  hover.flash = 6;
  assert.notEqual(w.tileAt(Math.floor(hover.x), Math.floor(hover.y)), T.WATER, 'Hovercraft is over land');
  aiHard.interceptSaboteursAndSaveTransports();
  assert.equal(hover.cargo.length, 0, 'Damaged Hovercraft on land emergency-unloads cargo');

  // 3) 简单 AI (incomeMul < 0.85) 保持克制，不触发反渗透微操
  const wEasy = createSkirmish(19002, 'plains', GAME_MODES.classic);
  const eYard = wEasy.buildingsOf('enemy')[0];
  const aiEasy = new Commander(wEasy, 'enemy', 'easy');
  const easyDef = wEasy.addUnit('enemy', 'rifle', eYard.x - 3, eYard.y + 2);
  wEasy.addUnit('player', 'engineer', eYard.x - 5, eYard.y + 2);
  aiEasy.interceptSaboteursAndSaveTransports();
  assert.notEqual(easyDef.order?.type, 'attack', 'Easy AI stays forgiving');
});

test('V190: Field Manual 同步 V187–V190 全特性且 EN 零中文残留', () => {
  const enHtml = helpManualHtml('en');
  const zhHtml = helpManualHtml('zh');
  assert.match(enHtml, /V(19\d|[2-9]\d\d)/);
  assert.ok(enHtml.includes('Control Group [1–9]') && enHtml.includes('Minimap &amp; 3D Hover Cards') && enHtml.includes('infiltrating Engineers'));
  assert.equal(CJK.test(enHtml), false, 'EN Field Manual has zero CJK');
  assert.match(zhHtml, /V(19\d|[2-9]\d\d)/);
  assert.ok(zhHtml.includes('V100 黄金版') && zhHtml.includes('V150 黄金里程碑'));
  assert.ok(zhHtml.includes('1–9 编队徽章') && zhHtml.includes('优先拦截渗透工程师'));
});
