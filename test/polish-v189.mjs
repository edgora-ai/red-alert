// V189: #hoverCard 3D 悬停侦察情报升级（己方实时产线/暂挂、登陆艇载员、英雄大招就绪 + 敌方工程师渗透彩蛋提示 + 迷雾隐私零泄露）
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { buildHoverCardData } from '../src/render/ui.js';

const CJK = /[\u4e00-\u9fff]/;

test('V189: 悬停己方生产建筑、登陆艇与英雄单位呈现实时产线、载员清单与大招状态，EN 零中文', () => {
  const w = createSkirmish(18901, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const fac = w.addBuilding('player', 'factory', yard.x + 6, yard.y);
  fac.queue = ['cheetah', 'prism'];
  fac.progress = 120;

  const facProd = buildHoverCardData(w, fac, true);
  assert.ok(facProd.note.includes('Producing: Cheetah II MBT') && facProd.note.includes('(+1)'));
  assert.equal(CJK.test(facProd.note), false);

  fac.prodPaused = true;
  const facHold = buildHoverCardData(w, fac, true);
  assert.ok(facHold.note.includes('On Hold: Cheetah II MBT') && facHold.note.includes('[Alt+P]'));
  assert.equal(CJK.test(facHold.note), false);

  // 两栖气垫登陆艇展示载员格数与舱内单位清单
  const hover = w.addUnit('player', 'hovercraft', yard.x + 4, yard.y - 3);
  hover.cargo = [{ type: 'cheetah', weight: 2 }, { type: 'rifle', weight: 1 }];
  const hcHover = buildHoverCardData(w, hover, true);
  assert.ok(hcHover.tags.some(t => t.text === '⚓ Cargo 3/6'));
  assert.ok(hcHover.note.includes('Onboard: Cheetah II MBT, Assault Rifleman'));
  assert.equal(CJK.test(hcHover.note), false);

  // 英雄单位展示 [W] 终极技就绪 / 冷却态
  const titan = w.addUnit('player', 'titan', yard.x + 5, yard.y - 2);
  titan.skillCd = 0;
  const hcTitanReady = buildHoverCardData(w, titan, true);
  assert.ok(hcTitanReady.note.includes('[W] Rail Pierce: READY'));
  assert.equal(CJK.test(hcTitanReady.note), false);
  titan.skillCd = TICK_RATE * 12;
  const hcTitanCd = buildHoverCardData(w, titan, true);
  assert.ok(hcTitanCd.note.includes('[W] Rail Pierce: CD 12s'));
});

test('V189: 悬停敌方核心建筑展示红警工程师渗透情报且绝不泄露敌方生产队列、断电或大招冷却', () => {
  const w = createSkirmish(18902, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const foeRef = w.addBuilding('enemy', 'refinery', yard.x + 3, yard.y - 3);
  const foePow = w.addBuilding('enemy', 'power', yard.x + 6, yard.y - 3);
  const foeFac = w.addBuilding('enemy', 'factory', yard.x + 3, yard.y - 7);
  foeFac.queue = ['apoc'];
  foeFac.poweredOff = true;
  const foeHero = w.addUnit('enemy', 'volkov', yard.x + 2, yard.y - 2);
  foeHero.skillCd = TICK_RATE * 15;
  const scout = w.addUnit('player', 'sniper', yard.x + 3, yard.y - 5);
  scout.holdFire = true;
  for (let i = 0; i < 8; i++) w.tick();

  const hcRef = buildHoverCardData(w, foeRef, true);
  assert.ok(hcRef.note.includes('Steal 25% enemy credits'));
  assert.equal(CJK.test(hcRef.note), false);

  const hcPow = buildHoverCardData(w, foePow, true);
  assert.ok(hcPow.note.includes('8s enemy base blackout'));

  const hcFac = buildHoverCardData(w, foeFac, true);
  assert.ok(hcFac.note.includes('Steal 3× Veteran Blueprints'));
  assert.equal(hcFac.note.includes('Apocalypse'), false, 'Never leaks enemy queue');
  assert.equal(hcFac.tags.some(t => t.text.includes('Powered Off')), false, 'Never leaks enemy poweredOff');

  const hcFoeHero = buildHoverCardData(w, foeHero, true);
  assert.equal(hcFoeHero.note.includes('CD 15s'), false, 'Never leaks enemy hero ult cooldown');
});
