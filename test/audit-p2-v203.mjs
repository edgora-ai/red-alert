import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { canOverchargeTarget } from '../src/data/entityTraits.js';
import { createSkirmish } from '../src/sim/world.js';
import { createMatch } from '../src/sim/match.js';
import { createLockstepController } from '../src/sim/lockstep.js';
import { castPower, applyCrateReward } from '../src/sim/powers.js';
import { updateTacticalStates, TACTIC_RULES } from '../src/sim/combatTactics.js';
import { applyDamage } from '../src/sim/combat.js';
import { P2pClient } from '../src/net/p2pClient.js';
import { buildMicroTiles } from '../src/render/ui.js';
import { getFactionTechTree } from '../src/render/techTree.js';
import { BUILDINGS, UNITS, GAME_MODES } from '../src/config.js';

test('V203-1: 主动变卖建筑退还已预付排队队列，战毁仍不退款；断电雷达失去前置科技', () => {
  const w = createSkirmish(20301, 'standard', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const fac = w.addBuilding('player', 'factory', yard.tx + 5, yard.ty);
  const rad = w.addBuilding('player', 'radar', yard.tx + 9, yard.ty);
  w.credits.player = 5000;
  // 排队 2 辆猎豹（$1600）并暂挂，随后主动变卖工厂
  assert.equal(w.cmdProduce('player', 'cheetah', 2), true);
  assert.equal(w.credits.player, 5000 - UNITS.cheetah.cost * 2);
  fac.prodPaused = true;
  assert.equal(w.cmdSell('player', fac.id), true);
  const expectedAfterSell = 5000 + Math.floor(BUILDINGS.factory.cost / 2);
  assert.equal(w.credits.player, expectedAfterSell, '主动变卖建筑必须全额退还队列费用 + 50% 建筑残值');

  // 战毁建筑则不退还队列费用
  const fac2 = w.addBuilding('player', 'factory', yard.tx + 5, yard.ty + 4);
  w.credits.player = 3000;
  assert.equal(w.cmdProduce('player', 'cheetah', 1), true);
  const credBeforeKill = w.credits.player;
  w.killEntity(fac2, { side: 'enemy', dead: false, id: -1 });
  assert.equal(w.credits.player, credBeforeKill, '战毁建筑不退还排队费用');

  // 雷达手动断电后不再满足 T2 前置科技
  w.addBuilding('player', 'factory', yard.tx + 5, yard.ty);
  w.credits.player = 5000;
  assert.equal(w.canProduce('player', 'prism').ok, true);
  rad.poweredOff = true;
  const checkOff = w.canProduce('player', 'prism');
  assert.equal(checkOff.ok, false, '断电雷达不得继续解锁 T2 光棱坦克');
  assert.equal(checkOff.missing, 'radar');
});

test('V203-2: 建筑自修满血自动关闭 repairSelf，Boss EMP 打断击杀正确结算击杀与赏金，7:00 资金箱必发 $1200，onboardBonus 锁死 $300', () => {
  const w = createSkirmish(20302, 'standard', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  yard.hp = yard.maxHp - 0.5;
  yard.repairSelf = true;
  for (let i = 0; i < 6; i++) w.tick();
  assert.equal(yard.hp, yard.maxHp);
  assert.equal(yard.repairSelf, false, '建筑修满血后必须自动关闭 repairSelf');

  // Boss 蓄力被玩家 EMP 打断并致死 → 必须结算玩家击杀、击毁价值与 Boss 悬赏
  const boss = w.addUnit('enemy', 'apoc', yard.x + 8, yard.y);
  boss.isBoss = true;
  boss.hp = Math.min(80, TACTIC_RULES.interruptBonusDmg - 20);
  boss.telegraph = { kind: 'emp', x: yard.x, y: yard.y, r: 3.5, ttl: 20, max: 20, dmg: 180, dtype: 'energy' };
  const killsBefore = w.stats.player.kills;
  const credBefore = w.credits.player;
  w.powerCd.player.emp = 0;
  assert.equal(castPower(w, 'player', 'emp', boss.x, boss.y), true);
  updateTacticalStates(w, boss, null, applyDamage);
  assert.equal(boss.dead, true, 'EMP 打断额外伤害击杀残血 Boss');
  assert.equal(w.stats.player.kills, killsBefore + 1, 'EMP 打断击杀 Boss 必须记入玩家击杀数');
  assert.ok(w.credits.player > credBefore, 'EMP 打断击杀 Boss 必须发放王牌/Boss 悬赏');

  // 7:00 决战资金箱（kind=credits, amount=1200）必中资金奖励而非随机吞掉
  const tank = w.unitsOf('player')[0];
  for (let trial = 0; trial < 10; trial++) {
    const before = w.credits.player;
    applyCrateReward(w, tank, { id: 900 + trial, x: tank.x, y: tank.y, kind: 'credits', amount: 1200 });
    assert.equal(w.credits.player, before + 1200, '定向 $1200 决战资金箱每次都必须全额发放');
  }

  // onboardBonus 严禁信任客户端传入任意金额
  const beforeOnb = w.credits.player;
  w.issueCommand('player', { type: 'onboardBonus', amount: 999999 });
  assert.equal(w.credits.player, beforeOnb + 300, 'onboardBonus 必须固定发放 $300');
});

test('V203-3: 锁步 deferInitialFlush 消除 Turn-2 同步竞态，P2P 支持 sendMatchEnd 与 onDisconnect，多建筑微操格与科技树限编生效', () => {
  const m = createMatch({ seed: 20303, mapKey: 'standard', modeKey: 'classic' });
  let controller = null;
  const sent = [];
  // 模拟同步传输在 sendTurn 时立即回推 Turn 2（曾因 controller 尚未赋值导致丢包卡死）
  controller = createLockstepController({
    match: m,
    localSide: 'player',
    deferInitialFlush: true,
    sendTurn: payload => {
      sent.push(payload.turn);
      controller.deliverTurn({ turn: payload.turn, commands: [], takeovers: [] });
    },
  });
  assert.equal(sent.length, 0, 'deferInitialFlush=true 时构造阶段不提前发包');
  controller.flushInitial();
  assert.deepEqual(sent, [2]);
  // 推进 9 tick（跨越 Turn 0, 1, 2）不得卡在 waitingTurn=2
  for (let i = 0; i < 9; i++) {
    const st = controller.stepTick();
    assert.equal(st.waiting, false, `tick ${i} 不应卡死等待 Turn 2`);
  }

  // P2pClient.sendMatchEnd 重置 inMatch 与 combiner
  let discCalled = 0;
  const p2p = new P2pClient({ onDisconnect: () => { discCalled++; } });
  p2p.inMatch = true;
  p2p.combiner = { markPeerDropped() {} };
  p2p.sendMatchEnd();
  assert.equal(p2p.inMatch, false);
  assert.equal(p2p.combiner, null);
  assert.equal(discCalled, 0);

  // 多建筑微操格 + 科技树 noSuperweapons/唯一英雄状态
  const w = m.world;
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const fac = w.addBuilding('player', 'factory', yard.tx + 5, yard.ty);
  fac.hp = Math.round(fac.maxHp * 0.4);
  const tiles = buildMicroTiles(w, [yard, fac], true);
  assert.equal(tiles.length, 2, '多选建筑应生成可点击/右键维修的建筑微操格');
  assert.equal(tiles[0].id, fac.id, '受损建筑微操格优先前置');

  w.noSuperweapons = true;
  w.addUnit('player', 'vanguard', yard.x + 2, yard.y + 2);
  const cols = getFactionTechTree('player', w, 'player');
  const allNodes = cols.flatMap(c => c.nodes);
  assert.equal(allNodes.find(n => n.id === 'super')?.blockReason, 'noSuperweapons');
  assert.equal(allNodes.find(n => n.id === 'vanguard')?.state, 'built');

  // 静态校验 bindWorldSubsystems 清理悬停与目标残留 + 右键超频覆盖 prism_tower/tesla_trooper
  const mainSrc = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.ok(mainSrc.includes('hoverHudIds: null, hoverCoordBeacon: null, hoverHeroSkill: false, aimCursor: false'));
  assert.ok(mainSrc.includes('deferInitialFlush: true') && mainSrc.includes('pendingLanTurns'));
  const inputSrc = fs.readFileSync(new URL('../src/render/input.js', import.meta.url), 'utf8');
  assert.ok(inputSrc.includes('canOverchargeTarget'), 'input.js delegates overcharge check to capability layer');
  assert.equal(canOverchargeTarget({ kind: 'unit', type: 'vanguard' }, { kind: 'building', type: 'prism_tower' }), true);
  assert.equal(canOverchargeTarget({ kind: 'unit', type: 'tesla_trooper' }, { kind: 'building', type: 'tesla' }), true);
  assert.equal(canOverchargeTarget({ kind: 'unit', type: 'rifle' }, { kind: 'building', type: 'tesla' }), false);
});
