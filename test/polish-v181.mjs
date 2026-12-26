// V181: 智能意图提示 (resolveSmartIntent) 新增敌方铁幕减伤转火警告与 EMP 瘫痪单位/炮塔免费输出窗口
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { resolveSmartIntent } from '../src/render/tacticalUx.js';

const CJK = /[\u4e00-\u9fff]/;

test('V181: 悬停敌方铁幕重坦触发 ironShielded 减伤预警；悬停 EMP 瘫痪单位/炮塔触发 empTarget 窗口（工程兵仍优先劫车）', () => {
  const w = createSkirmish(18101, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const myTank = w.addUnit('player', 'cheetah', yard.x + 3, yard.y);
  const foeTank = w.addUnit('enemy', 'tyrant', yard.x + 7, yard.y);
  foeTank.dir = Math.PI; // 正面朝向我方，不触发侧背绕后

  foeTank.ironCurtain = Math.round(TICK_RATE * 4.2);
  const icEn = resolveSmartIntent(w, [myTank], foeTank, foeTank.x, foeTank.y, { en: true });
  const icZh = resolveSmartIntent(w, [myTank], foeTank, foeTank.x, foeTank.y, { en: false });
  assert.equal(icEn?.kind, 'ironShielded');
  assert.ok(icEn.label.includes('-70% DMG · 5s'));
  assert.ok(icZh.label.includes('铁幕减伤'));
  assert.equal(CJK.test(`${icEn.label} ${icEn.sub}`), false);

  foeTank.ironCurtain = 0;
  foeTank.stun = Math.round(TICK_RATE * 2.7);
  const empEn = resolveSmartIntent(w, [myTank], foeTank, foeTank.x, foeTank.y, { en: true });
  assert.equal(empEn?.kind, 'empTarget');
  assert.ok(empEn.label.includes('3s'));
  assert.equal(CJK.test(`${empEn.label} ${empEn.sub}`), false);

  // 选中工程兵时仍优先 hijack 破门劫车
  const eng = w.addUnit('player', 'engineer', yard.x + 3, yard.y + 1);
  const hij = resolveSmartIntent(w, [eng], foeTank, foeTank.x, foeTank.y, { en: true });
  assert.equal(hij?.kind, 'hijack');

  // 敌方 EMP 瘫痪磁暴塔触发免费强拆窗口
  const tesla = w.addBuilding('enemy', 'tesla', yard.x + 9, yard.y);
  tesla.stun = Math.round(TICK_RATE * 3.1);
  const bEmpEn = resolveSmartIntent(w, [myTank], tesla, tesla.x, tesla.y, { en: true });
  assert.equal(bEmpEn?.kind, 'empTarget');
  assert.ok(bEmpEn.label.includes('4s'));
  assert.equal(CJK.test(`${bEmpEn.label} ${bEmpEn.sub}`), false);
});
