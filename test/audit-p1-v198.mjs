import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, BUILDINGS, UNITS, T } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { Commander } from '../src/sim/ai.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

const CJK = /[\u4e00-\u9fff]/;

test('V198-1: AI 补矿车优先于 savingTech/savingUlt、失效 savingUlt 自动释放、低电缺钱优先建常规电厂且唯一矿厂不白白减载', () => {
  const w = createSkirmish(19801, 'plains', GAME_MODES.classic);
  const ai = new Commander(w, 'enemy', 'hard');
  const yard = w.buildingsOf('enemy').find(b => b.type === 'yard');
  const fac = w.addBuilding('enemy', 'factory', yard.tx - 5, yard.ty);
  // 摧毁敌方全部矿车，并令其无雷达/无核电（savingTech=true）且卡在失效 savingUlt='apoc'
  for (const h of w.unitsOf('enemy').filter(u => u.type === 'harvester')) {
    h.dead = true;
    w.entities.delete(h.id);
  }
  ai.savingUlt = 'apoc';
  w.credits.enemy = UNITS.harvester.cost + 100;
  ai.produceArmy();
  assert.equal(ai.savingUlt, null, '缺失前置建筑时失效 savingUlt 应立即释放');
  assert.equal(fac.queue[0], 'harvester', '即使 savingTech=true，缺失矿车仍必须最高优先补产');

  // 低电缺口 <= -60 且仅有 $700（买不起 $1200 核电但买得起 $600 电厂）→ 必须选 power 破冰！
  w.addBuilding('enemy', 'radar', yard.tx - 5, yard.ty + 4);
  w.power.enemy = { supply: 40, demand: 120, low: true };
  w.credits.enemy = 700;
  assert.equal(ai.nextBuilding(), 'power', '低电且资金不足核电时必须优先建造常规电厂');

  // 唯一精炼厂在关停后仍无法填平电缺口时，cmdShedPower 不应白白断电精炼厂
  const w2 = createSkirmish(19802, 'plains', GAME_MODES.classic);
  const pYard = w2.buildingsOf('player').find(b => b.type === 'yard');
  const pRef = w2.buildingsOf('player').find(b => b.type === 'refinery');
  // 删除电厂并加 3 座激光塔制造巨大电缺口（单关精炼厂 -30 绝对填不平）
  for (const b of w2.buildingsOf('player').filter(x => x.type === 'power')) {
    b.dead = true;
    w2.entities.delete(b.id);
  }
  w2.addBuilding('player', 'laser', pYard.tx + 5, pYard.ty);
  w2.addBuilding('player', 'laser', pYard.tx + 7, pYard.ty);
  w2.addBuilding('player', 'laser', pYard.tx + 5, pYard.ty - 3);
  w2.tick();
  assert.equal(w2.power.player.low, true);
  const ok = w2.issueCommand('player', { type: 'shedPower' });
  assert.equal(ok, false, '唯一精炼厂无法解决缺电时不应白白断电拖垮经济');
  assert.equal(!!pRef.poweredOff, false, '唯一精炼厂保持供电');
});

test('V198-2: AI 受击检测基于 45-tick lastHitTick 窗口（不漏检 4-tick flash），且浅水岸边濒毁气垫艇正常抢滩保兵', () => {
  const w = createSkirmish(19803, 'river', GAME_MODES.classic);
  const ai = new Commander(w, 'enemy', 'hard');
  const yard = w.buildingsOf('enemy').find(b => b.type === 'yard');
  w.addBuilding('enemy', 'repair', yard.tx - 5, yard.ty + 3);
  w.tickCount = 300;

  // 老兵重坦在 20 ticks 前受击（flash 已衰减归零，但 lastHitTick 在 45-tick 窗口内）→ 仍应触发倒车撤修
  const tank = w.addUnit('enemy', 'tyrant', yard.x - 10, yard.y + 8);
  tank.level = 1;
  tank.hp = Math.round(tank.maxHp * 0.25);
  tank.flash = 0;
  tank.lastHitTick = 280;
  ai.retreatDamagedElites();
  assert.equal(tank.order?.reverse, true, 'flash=0 但 lastHitTick 在 45 帧窗口内仍应触发老兵倒车撤修');

  // 矿车在 25 ticks 前受击（flash=0）→ 仍应逃回精炼厂
  const harv = w.unitsOf('enemy').find(u => u.type === 'harvester');
  harv.hp = Math.round(harv.maxHp * 0.45);
  harv.flash = 0;
  harv.lastHitTick = 275;
  harv.load = 300;
  harv.harvest = { state: 'mining' };
  ai.manageHarvesterAndBaseSurvival();
  assert.equal(harv.harvest?.state, 'toRefinery', 'flash=0 但近期受击的矿车仍应避险返厂');

  // 找到一格紧贴陆地的浅水格（T.WATER 且 2 格内有陆地），放濒毁载兵气垫艇 + flash=0 / lastHitTick=285
  let shoreWater = null;
  for (let ty = 40; ty < 56 && !shoreWater; ty++) {
    for (let tx = 14; tx < 80 && !shoreWater; tx++) {
      if (w.tileAt(tx, ty) === T.WATER && w.tileAt(tx, ty - 1) === T.GRASS && w.bgrid[w.idx(tx, ty - 1)] < 0) {
        shoreWater = { tx, ty };
      }
    }
  }
  assert.ok(shoreWater, '河谷图应存在贴岸浅水格');
  const hover = w.addUnit('enemy', 'hovercraft', shoreWater.tx + 0.5, shoreWater.ty + 0.5);
  hover.cargo = [{ id: 9991, type: 'rifle', hp: 100, maxHp: 100, weight: 1, level: 0, xp: 0, dmgMul: 1 }];
  hover.hp = Math.round(hover.maxHp * 0.35);
  hover.flash = 0;
  hover.lastHitTick = 285;
  ai.interceptSaboteursAndSaveTransports();
  assert.equal(hover.cargo.length, 0, '浅水岸边近期受击濒毁的气垫艇应紧急抢滩卸载保兵');
});

test('V198-3: manageAmphibiousRaid 解除空船 crossing 死锁并校验可登船单位；defendBase 覆盖分矿且保护撤修/充能/不派陆军追空军', () => {
  const w = createSkirmish(19804, 'river', GAME_MODES.classic);
  const ai = new Commander(w, 'enemy', 'hard');
  const yard = w.buildingsOf('enemy').find(b => b.type === 'yard');

  // 1) 空船卡在 crossing 状态 → 自动清空 amphibState 并返航
  const hover = w.addUnit('enemy', 'hovercraft', 48.5, 48.5);
  hover.cargo = [];
  ai.amphibState = { hoverId: hover.id, phase: 'crossing', landX: 48.5, landY: 54.5, since: 10 };
  ai.manageAmphibiousRaid();
  assert.equal(ai.amphibState, null, '空载气垫艇处于 crossing 状态时必须立即复位避免永久死锁');
  assert.equal(hover.order?.type, 'move', '空载远岸气垫艇应自动返航基地接兵');

  // 2) defendBase：覆盖分矿精炼厂遇袭 + 空军入侵仅派防空单位 + 不抽走撤修坦克/充能磁暴步兵/气垫艇
  for (const u of [...w.unitsOf('enemy')]) { w.entities.delete(u.id); }
  const expRef = w.addBuilding('enemy', 'refinery', 22, 22);
  const coil = w.addBuilding('enemy', 'tesla', 26, 22);
  const charger = w.addUnit('enemy', 'tesla_trooper', coil.x + 1, coil.y);
  const retreating = w.addUnit('enemy', 'tyrant', expRef.x + 3, expRef.y);
  retreating.order = { type: 'move', x: yard.x, y: yard.y, reverse: true };
  const groundTank = w.addUnit('enemy', 'tyrant', expRef.x + 4, expRef.y + 2);
  const aaHunter = w.addUnit('enemy', 'hunter', expRef.x + 5, expRef.y + 2);
  const hover2 = w.addUnit('enemy', 'hovercraft', expRef.x + 2, expRef.y + 4);
  // 敌方空中炮艇逼近分矿精炼厂
  w.addUnit('player', 'gunship', expRef.x + 6, expRef.y + 6);

  ai.defendCd = 0;
  ai.defendBase();
  assert.equal(aaHunter.order?.type, 'attackmove', '分矿遇空袭时防空猎手应立即出击拦截');
  assert.notEqual(groundTank.order?.type, 'attackmove', '纯对地暴君坦克不得被派去白追空中单位');
  assert.equal(retreating.order?.reverse, true, '倒车撤修中的残血重坦不得被 defendBase 强拉回前线');
  assert.notEqual(charger.order?.type, 'attackmove', '正在为磁暴线圈充能的磁暴步兵不得被拉走');
  assert.notEqual(hover2.order?.type, 'attackmove', '两栖气垫登陆艇不得被充作基地守军');
});

test('V198-4: Field Manual 同步 V198 全新条目且 EN 零中文残留', () => {
  const enHtml = helpManualHtml('en');
  const zhHtml = helpManualHtml('zh');
  assert.match(enHtml, /V(19[8-9]|[2-9]\d\d)/);
  assert.ok(enHtml.includes('V73–V150') && enHtml.includes('smoke clouds actively break distant enemy target locks'));
  assert.equal(CJK.test(enHtml), false, 'EN Field Manual V198 has zero CJK');
  assert.match(zhHtml, /V(19[8-9]|[2-9]\d\d)/);
  assert.ok(zhHtml.includes('V100 黄金版') && zhHtml.includes('V150 黄金里程碑') && zhHtml.includes('战术烟幕立即打断敌军远距锁定'));
});
