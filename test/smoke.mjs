// 无头冒烟测试：模拟数千 tick，验证经济/生产/战斗/AI 全链路不崩
// 运行：node test/smoke.mjs

import { createSkirmish } from '../src/sim/world.js';
import { Commander } from '../src/sim/ai.js';

let failures = 0;
function check(name, cond, extra = '') {
  const ok = !!cond;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  (' + extra + ')' : ''}`);
  if (!ok) failures++;
}

const world = createSkirmish(20260801);
const ai = new Commander(world, 'enemy');
const originYard = world.buildingsOf('player').find(b => b.type === 'yard'); // 随机地图：记住初始基地位（生成时已清场）

const startCredits = world.credits.player;
const enemyStartUnits = world.unitsOf('enemy').length;
const enemyTotalHp = world.unitsOf('enemy').reduce((s, u) => s + u.hp, 0);

// —— 阶段1：跑 1800 tick（60s），验证采矿经济 ——
// 注：前三个阶段不驱动 AI，保证玩家侧机制测试不受 AI 快攻干扰（AI 在阶段4单独测）
for (let i = 0; i < 1800; i++) world.tick();
check('初始实体数量正常', world.entities.size > 10, `entities=${world.entities.size}`);
check('采矿带来资金增长', world.credits.player > startCredits, `credits ${startCredits} -> ${world.credits.player}`);
check('电力供应正常（未低电）', world.power.player.supply > 0, `supply=${world.power.player.supply} demand=${world.power.player.demand}`);

// —— 阶段2：玩家下生产命令（每个环节都断言，避免连锁误判）——
function produceAndPlace(item, tx, ty, maxTicks = 1500) {
  world.issueCommand('player', { type: 'produce', item });
  for (let i = 0; i < maxTicks && world.sides.player.placing !== item; i++) world.tick();
  if (world.sides.player.placing !== item) return false;
  return world.issueCommand('player', { type: 'build', tx, ty });
}

check('电厂建造并放置成功', produceAndPlace('power', 15, 83) === true);
check('兵营建造并放置成功', produceAndPlace('barracks', 12, 86) === true);
check('战车工厂建造并放置成功', produceAndPlace('factory', 15, 79) === true);

// 生产 3 辆猎豹坦克
const tanksBefore = world.unitsOf('player').filter(u => u.type === 'cheetah').length;
world.issueCommand('player', { type: 'produce', item: 'cheetah' });
world.issueCommand('player', { type: 'produce', item: 'cheetah' });
world.issueCommand('player', { type: 'produce', item: 'cheetah' });
for (let i = 0; i < 1800; i++) world.tick();
const tanksAfter = world.unitsOf('player').filter(u => u.type === 'cheetah').length;
check('坦克生产成功（+3）', tanksAfter >= tanksBefore + 3, `cheetah ${tanksBefore} -> ${tanksAfter}`);

// —— 阶段3：强制交火，验证伤害模型 ——
const cheetah = world.unitsOf('player').find(u => u.type === 'cheetah');
const foe = world.unitsOf('enemy')[0];
if (cheetah && foe) {
  cheetah.x = foe.x - 4; cheetah.y = foe.y; // 空降到射程内
  world.issueCommand('player', { type: 'attack', ids: [cheetah.id], targetId: foe.id });
  for (let i = 0; i < 600; i++) world.tick();
}
const enemyTotalHpAfter = world.unitsOf('enemy').reduce((s, u) => s + u.hp, 0);
check('交火造成伤害', enemyTotalHpAfter < enemyTotalHp || world.unitsOf('enemy').length < enemyStartUnits,
  `enemyHp ${Math.round(enemyTotalHp)} -> ${Math.round(enemyTotalHpAfter)}`);

// —— 阶段3.5：老兵/战报/警报系统 ——
const vetUnit = world.unitsOf('player').find(u => u.weapon && u.type !== 'harvester');
if (vetUnit) {
  world.addXp(vetUnit, 300);
  check('老兵晋升（经验→等级/火力加成）', vetUnit.level >= 1 && vetUnit.dmgMul > 1,
    `level=${vetUnit.level} dmgMul=${vetUnit.dmgMul.toFixed(2)}`);
}
const victim = world.unitsOf('enemy')[1] || world.unitsOf('enemy')[0];
if (vetUnit && victim) {
  const killsBefore = world.stats.player.kills;
  victim.hp = 1;
  victim.x = vetUnit.x + 1; victim.y = vetUnit.y;
  const { applyDamage } = await import('../src/sim/combat.js');
  applyDamage(world, victim, 10, 'shell', vetUnit);
  check('击杀计入战报并积累经验', world.stats.player.kills === killsBefore + 1 && vetUnit.xp > 0,
    `kills=${world.stats.player.kills} xp=${vetUnit.xp}`);
}
const playerUnit = world.unitsOf('player')[0];
const alertsBefore = world.alerts.length;
if (playerUnit) {
  const { applyDamage } = await import('../src/sim/combat.js');
  applyDamage(world, playerUnit, 5, 'bullet', null);
}
check('受击产生警报点（小地图/AI 防守用）', world.alerts.length > alertsBefore,
  `alerts ${alertsBefore} -> ${world.alerts.length}`);

// —— 阶段4：长跑 6000 tick，验证 AI 建造与系统稳定 ——
const enemyBuildingsBefore = world.buildingsOf('enemy').length;
for (let i = 0; i < 6000 && !world.winner; i++) { world.tick(); ai.tick(); }
const enemyBuildingsAfter = world.buildingsOf('enemy').length;
check('AI 持续扩张建筑', enemyBuildingsAfter >= enemyBuildingsBefore, `enemy buildings ${enemyBuildingsBefore} -> ${enemyBuildingsAfter}`);
check('模拟长跑无异常结束', true, `tick=${world.tickCount} winner=${world.winner ?? '未分胜负'}`);

// —— 阶段5：科技研发（AI 行为已在阶段4验证；此后转入机制验证——清场敌方部队并停用波次，排除随机拆家干扰） ——
for (const e of [...world.entities.values()]) if (e.side === 'enemy' && e.kind === 'unit') world.entities.delete(e.id);
ai.waveCd = 99999999;
if (!world.buildingsOf('player').some(b => b.type === 'yard')) world.addBuilding('player', 'yard', originYard.tx, originYard.ty);
if (!world.buildingsOf('player').some(b => b.type === 'power')) world.addBuilding('player', 'power', originYard.tx + 4, originYard.ty); // 防低电减半研发速度
world.credits.player = 9000;
function findPlace(btype) {
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  for (let r = 2; r <= 12; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      if (world.canPlace('player', btype, yard.tx + dx, yard.ty + dy)) return { tx: yard.tx + dx, ty: yard.ty + dy };
    }
  }
  return null;
}
check('雷达站建造并放置成功', produceAndPlace('radar', (() => { const p = findPlace('radar'); return p.tx; })(), (() => { const p = findPlace('radar'); return p.ty; })()) === true);
const fireBefore = world.upgrades.player.fire;
world.issueCommand('player', { type: 'produce', item: 'ap' });
let apQueued = false;
for (const b of world.buildingsOf('player')) if (b.queue?.includes('ap')) apQueued = true;
check('科技进入研发队列（雷达站）', apQueued);
// AI 可能中途拆掉雷达：自愈式等待（雷达/订单丢失就重建续排），保证确定性完成
for (let i = 0; i < 3600 && !world.upgrades.player.owned.has('ap'); i++) {
  world.tick();
  let yard5 = world.buildingsOf('player').find(b => b.type === 'yard');
  if (!yard5) {
    world.addBuilding('player', 'yard', originYard.tx, originYard.ty);
    world.addBuilding('player', 'power', originYard.tx + 4, originYard.ty);
    continue;
  }
  const radar5 = world.buildingsOf('player').find(b => b.type === 'radar');
  if (!radar5 || !radar5.queue.includes('ap')) {
    world.credits.player = 12000;
    if (!radar5) {
      const spot5 = findPlace('radar');
      if (spot5) world.addBuilding('player', 'radar', spot5.tx, spot5.ty);
    }
    const r5 = world.buildingsOf('player').find(b => b.type === 'radar');
    if (r5 && !r5.queue.includes('ap')) world.issueCommand('player', { type: 'produce', item: 'ap' });
  }
}
check('精准弹药研发完成（全军火力+20%）', world.upgrades.player.fire === 1.2 && world.upgrades.player.owned.has('ap'),
  `fire=${world.upgrades.player.fire}`);
check('重复研发被拒绝', world.issueCommand('player', { type: 'produce', item: 'ap' }) === false);

// —— 阶段6：火箭炮齐射 ——
const target6 = world.unitsOf('enemy')[0] || world.addUnit('enemy', 'tyrant', 30.5, 55.5);
const mlrs = target6 ? world.addUnit('player', 'mlrs', target6.x - 6, target6.y) : null;
let maxProj = 0;
if (target6 && mlrs) {
  mlrs.order = { type: 'attack', x: target6.x, y: target6.y };
  mlrs.targetId = target6.id;
  for (let i = 0; i < 120; i++) { world.tick(); maxProj = Math.max(maxProj, world.projectiles.length); }
}
check('火箭炮 6 连发齐射', maxProj >= 3, `maxProjectiles=${maxProj}`);

// —— 阶段7：命令响应（不可达目标也必须动起来） ——
const { T: TT } = await import('../src/config.js');
const px0 = 50, py0 = 50;
for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) world.tiles[world.idx(px0 + dx, py0 + dy)] = TT.GRASS;
for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
  if (Math.abs(dx) !== 2 && Math.abs(dy) !== 2) continue;
  world.tiles[world.idx(px0 + dx, py0 + dy)] = TT.ROCK; // 全封闭岩石口袋
}
const pocket = world.addUnit('player', 'rifle', px0 + 0.5, py0 + 0.5);
world.issueCommand('player', { type: 'move', ids: [pocket.id], x: px0 + 12, y: py0 + 12 });
for (let i = 0; i < 90; i++) world.tick();
check('不可达目标仍响应移动命令（直线逼近）', Math.hypot(pocket.x - px0 - 0.5, pocket.y - py0 - 0.5) > 0.8,
  `moved to ${pocket.x.toFixed(2)},${pocket.y.toFixed(2)}`);
const harv = world.unitsOf('player').find(u => u.type === 'harvester');
if (harv) {
  world.issueCommand('player', { type: 'attackmove', ids: [harv.id], x: 10, y: 10 });
  check('采矿车无视攻击移动（继续采矿）', harv.order.type !== 'attackmove', `order=${harv.order.type}`);
}

// —— 阶段8：中立补给站（工程师占领 + 持续收入） ——
// 找一块 2x2 无建筑占用的空地，铺成草地并留出工程师落位圈
function freeSpot2x2(tx0, ty0) {
  for (let r = 0; r < 20; r++) {
    for (let ty = ty0 - r; ty <= ty0 + r; ty++) {
      for (let tx = tx0 - r; tx <= tx0 + r; tx++) {
        let ok = true;
        for (let dy = -1; dy <= 2 && ok; dy++)
          for (let dx = -1; dx <= 2 && ok; dx++)
            if (!world.inBounds(tx + dx, ty + dy) || world.bgrid[world.idx(tx + dx, ty + dy)] !== -1) ok = false;
        if (!ok) continue;
        for (let dy = -1; dy <= 2; dy++)
          for (let dx = -1; dx <= 2; dx++) {
            world.tiles[world.idx(tx + dx, ty + dy)] = TT.GRASS;
            world.ore[world.idx(tx + dx, ty + dy)] = 0;
          }
        return { tx, ty };
      }
    }
  }
  return null;
}
const opSpot = freeSpot2x2(50, 30);
const op = world.addBuilding('neutral', 'outpost', opSpot.tx, opSpot.ty);
const eng = world.addUnit('player', 'engineer', opSpot.tx + 1.5, opSpot.ty + 2.5);
world.issueCommand('player', { type: 'capture', ids: [eng.id], targetId: op.id });
for (let i = 0; i < 240 && world.entities.get(op.id)?.side !== 'player'; i++) world.tick();
check('工程师占领中立补给站', world.entities.get(op.id)?.side === 'player', `side=${world.entities.get(op.id)?.side}`);
const cNeutral = world.credits.player;
for (let i = 0; i < 160; i++) world.tick();
check('中立补给站持续产出资金', world.credits.player - cNeutral >= 100, `+$${world.credits.player - cNeutral}`);

// —— 阶段9：修理厂（范围内载具自动维修 + 按耐久扣费） ——
// 临时移走采矿车与已占领补给站，隔离采矿/中立收入对资金断言的干扰
const harvsAway = world.unitsOf('player').filter(u => u.type === 'harvester');
harvsAway.forEach(h => world.entities.delete(h.id));
world.entities.delete(op.id);
world.credits.player = 12000;
const rp = findPlace('repair');
check('修理厂建造并放置成功', produceAndPlace('repair', rp.tx, rp.ty) === true);
const repB = world.buildingsOf('player').find(b => b.type === 'repair');
const repTank = world.addUnit('player', 'cheetah', repB.x + 0.5, repB.y + 0.5);
repTank.hp = repTank.maxHp * 0.3;
const cRepair = world.credits.player;
// 轮44：战时配给（矿车全灭时每5s+$60）会抬高资金水位→断言改为“维修生效且产生了维修扣费”
// （用 spent 军费开支…不，维修扣费不进 spent；改用 hp 上升 + 资金增量 < 配给上限 反证扣费发生）
world.lastMineTick = { player: world.tickCount, enemy: world.tickCount }; // 压住战时配给，隔离维修扣费断言
for (let i = 0; i < 300; i++) world.tick();
check('修理厂修复载具并扣费', repTank.hp > repTank.maxHp * 0.3 && world.credits.player < cRepair,
  `hp=${Math.round(repTank.hp)}/${Math.round(repTank.maxHp)} $${cRepair}->${Math.round(world.credits.player)}`);
harvsAway.forEach(h => world.entities.set(h.id, h)); // 归还采矿车与补给站
world.entities.set(op.id, op);

// —— 阶段10：狙击手光学迷彩（闭火隔离“开火现形”） ——
const sn = world.addUnit('player', 'sniper', 40.5, 40.5);
sn.cooldown = 5000; // 全程闭火：排除开火现形干扰
const foeTank = world.addUnit('enemy', 'tyrant', 44.5, 40.5);
foeTank.order = { type: 'idle' }; foeTank.path = null;
for (let i = 0; i < 100; i++) world.tick();
check('迷彩生效：远处敌人无法索敌狙击手', foeTank.targetId !== sn.id, `target=${foeTank.targetId}`);
sn.cloak = 45; // 强制现形（等效开火后显形窗口内）
for (let i = 0; i < 40 && foeTank.targetId !== sn.id; i++) world.tick();
check('现形后被正常索敌', foeTank.targetId === sn.id, `target=${foeTank.targetId}`);

// —— 阶段11：超级武器「轨道动能炮」（研发→锁定→落地→冷却） ——
world.credits.player = 20000;
const np = findPlace('npower');
check('核电站建造并放置成功', produceAndPlace('npower', np.tx, np.ty) === true);
world.issueCommand('player', { type: 'produce', item: 'super' });
for (let i = 0; i < 2200 && !world.upgrades.player.owned.has('super'); i++) world.tick();
check('轨道打击授权研发完成', world.upgrades.player.owned.has('super'));
check('泰坦机甲可进入战车工厂生产队列', (() => {
  world.credits.player = Math.max(world.credits.player, 5000);
  return world.issueCommand('player', { type: 'produce', item: 'titan' }) === true;
})());
const tSpot = freeSpot2x2(45, 70);
const tgt = world.addBuilding('enemy', 'power', tSpot.tx, tSpot.ty);
const hp0 = tgt.hp;
check('超武发射并进入冷却', world.issueCommand('player', { type: 'superstrike', x: tSpot.tx + 1, y: tSpot.ty + 1 }) === true);
check('冷却期间无法二次发射', world.issueCommand('player', { type: 'superstrike', x: tSpot.tx + 1, y: tSpot.ty + 1 }) === false);
for (let i = 0; i < 120; i++) world.tick();
check('轨道炮落地造成毁灭伤害', tgt.dead || tgt.hp < hp0 * 0.5,
  `hp ${Math.round(hp0)} -> ${tgt.dead ? '已摧毁' : Math.round(tgt.hp)}`);

// —— 收尾：迷雾与消息机制 ——
check('战争迷雾已刷新', world.fog.some(v => v >= 1));

// —— 阶段11.5：Shift×5 连点生产 + 编队分离 ——
world.credits.player = 20000;
const fac5 = world.buildingsOf('player').find(b => b.type === 'factory');
if (fac5) {
  fac5.queue.length = 0;
  const q0 = fac5.queue.length;
  world.issueCommand('player', { type: 'produce', item: 'rifle', n: 1 });
  const q1 = fac5.queue.length;
  // 步兵走兵营：工厂不应收单；找兵营测 ×5
  const bar5 = world.buildingsOf('player').find(b => b.type === 'barracks');
  if (bar5) {
    bar5.queue.length = 0;
    world.issueCommand('player', { type: 'produce', item: 'rifle', n: 5 });
    check('Shift×5 连点生产（一次排 5 个步兵）', bar5.queue.length === 5, `queue=${bar5.queue.length}`);
    bar5.queue.length = 0;
  } else {
    check('Shift×5 连点生产（无兵营跳过）', q1 === q0, `factory queue=${q1}`);
  }
}
const sepA = world.addUnit('player', 'cheetah', 25.5, 25.5);
const sepB = world.addUnit('player', 'cheetah', 25.55, 25.55);
const sepD0 = Math.hypot(sepA.x - sepB.x, sepA.y - sepB.y);
for (let i = 0; i < 30; i++) world.tick();
const sepD1 = Math.hypot(sepA.x - sepB.x, sepA.y - sepB.y);
check('重叠单位被分离推开（防叠罗汉）', sepD1 >= sepD0, `${sepD0.toFixed(3)} -> ${sepD1.toFixed(3)}`);

// —— 难度分级（读 DIFFS 配置，不写死数值，不随平衡调整误报） ——
const { Commander: C2 } = await import('../src/sim/ai.js');
const { DIFFS } = await import('../src/config.js');
const w2 = (await import('../src/sim/world.js')).createSkirmish(999);
const hardAI = new C2(w2, 'enemy', 'hard');
const easyAI = new C2(w2, 'enemy', 'easy');
check('难度分级生效（困难节奏全面快于简单）',
  hardAI.diff.trickle > easyAI.diff.trickle && hardAI.diff.waveGap < easyAI.diff.waveGap && hardAI.diff.waveCd0 < easyAI.diff.waveCd0,
  `trickle ${easyAI.diff.trickle}->${hardAI.diff.trickle}, gap ${easyAI.diff.waveGap}->${hardAI.diff.waveGap}`);
check('难度节奏口径一致（首波缓冲>波次间隔>0）',
  DIFFS.normal.waveCd0 > DIFFS.normal.waveGap && DIFFS.normal.waveGap > 0,
  `cd0=${DIFFS.normal.waveCd0} gap=${DIFFS.normal.waveGap}`);

// —— 阶段12：职业操控（排队/巡逻/固守/停止清队列） ——
const qTank = world.addUnit('player', 'cheetah', 30.5, 60.5);
world.issueCommand('player', { type: 'move', ids: [qTank.id], x: 35, y: 60 });
world.issueCommand('player', { type: 'move', ids: [qTank.id], x: 40, y: 60, queued: true });
check('Shift 排队移动（队列长度 1）', (qTank.oq?.length ?? 0) === 1, `oq=${qTank.oq?.length ?? 0}`);
world.issueCommand('player', { type: 'stop', ids: [qTank.id] });
check('停止清空移动队列', (qTank.oq?.length ?? 0) === 0 && qTank.order.type === 'idle', `order=${qTank.order.type}`);
const pTank = world.addUnit('player', 'cheetah', 30.5, 62.5);
world.issueCommand('player', { type: 'patrol', ids: [pTank.id], x: 36, y: 62 });
check('巡逻指令下发（两点往返）', pTank.order.type === 'patrol' && pTank.order.x2 === 36, `order=${pTank.order.type}`);
world.issueCommand('player', { type: 'hold', ids: [pTank.id] });
check('固守指令下发（原地开火）', pTank.order.type === 'hold', `order=${pTank.order.type}`);
world.issueCommand('player', { type: 'hold', ids: [pTank.id] });
check('再按固守切警戒（小范围追击）', pTank.order.type === 'guard', `order=${pTank.order.type}`);
// 巡逻往返：腿终点折返
const pp = world.addUnit('player', 'cheetah', 20.5, 20.5);
world.issueCommand('player', { type: 'patrol', ids: [pp.id], x: 21, y: 20 });
for (let i = 0; i < 240; i++) world.tick();
check('巡逻单位来回走动（往返腿切换）', Math.hypot(pp.x - 20.5, pp.y - 20.5) > 0.2, `at ${pp.x.toFixed(1)},${pp.y.toFixed(1)} leg=${pp.order.leg}`);
// 固守不追击：射程外敌人路过不追
const holder = world.unitsOf('player').find(u => u.type === 'cheetah' && u.order?.type !== 'patrol') || qTank;
world.issueCommand('player', { type: 'hold', ids: [holder.id] });
const hx = holder.x, hy = holder.y;
const passer = world.addUnit('enemy', 'rifle', hx + 7, hy);
passer.order = { type: 'move', x: hx + 12, y: hy };
world.setPath(passer, hx + 12, hy);
for (let i = 0; i < 90; i++) world.tick();
check('固守单位不追击（原地不动）', Math.hypot(holder.x - hx, holder.y - hy) < 0.5 && holder.order.type === 'hold',
  `moved ${Math.hypot(holder.x - hx, holder.y - hy).toFixed(2)}`);

// —— 阶段13：超级进化（阵营专属 / 链式 / 麻痹 / 幻影 / 空袭 / 建造加速） ——
function freeSpotN(tx0, ty0, n) {
  for (let r = 0; r < 24; r++) {
    for (let ty = ty0 - r; ty <= ty0 + r; ty++) {
      for (let tx = tx0 - r; tx <= tx0 + r; tx++) {
        let ok = true;
        for (let dy = -1; dy <= n && ok; dy++)
          for (let dx = -1; dx <= n && ok; dx++)
            if (!world.inBounds(tx + dx, ty + dy) || world.bgrid[world.idx(tx + dx, ty + dy)] !== -1) ok = false;
        if (!ok) continue;
        for (let dy = 0; dy < n; dy++)
          for (let dx = 0; dx < n; dx++) {
            world.tiles[world.idx(tx + dx, ty + dy)] = TT.GRASS;
            world.ore[world.idx(tx + dx, ty + dy)] = 0;
          }
        return { tx, ty };
      }
    }
  }
  return null;
}

// 13.1 阵营限定门
check('阵营门：玩家无法生产天启/基洛夫/磁暴线圈',
  world.canProduce('player', 'apoc').reason === '阵营限定'
  && world.canProduce('player', 'kirov').reason === '阵营限定'
  && world.canProduce('player', 'tesla').reason === '阵营限定');
check('阵营门：AI 无法生产光棱/幻影',
  world.canProduce('enemy', 'prism').reason === '阵营限定'
  && world.canProduce('enemy', 'mirage').reason === '阵营限定');

// 13.2 多战车工厂并行加速（+35%）
world.credits.player = 30000;
const fsp = freeSpotN(18, 72, 3);
world.addBuilding('player', 'factory', fsp.tx, fsp.ty);
const f1 = world.buildingsOf('player').find(b => b.type === 'factory');
f1.queue.length = 0;
world.issueCommand('player', { type: 'produce', item: 'hunter' });
const prog0 = f1.progress;
for (let i = 0; i < 30; i++) world.tick();
const progGain = f1.progress - prog0;
check('多战车工厂并行加速（30 tick 推进 >34）', progGain > 34, `gain=${progGain.toFixed(1)}`);
world.issueCommand('player', { type: 'cancelProduce', item: 'hunter' });

// 13.3 磁暴线圈：链式电弧跳双目标 + 麻痹
const sp3 = freeSpotN(40, 40, 1);
const tesla = world.addBuilding('enemy', 'tesla', sp3.tx, sp3.ty);
// 夹具自足：磁暴线圈耗电 60，敌方电网余量不足会低电停摆（既定机制：防御塔低电停火，
// 本测试对象是链式/麻痹而非电网）→ 余量不足时在敌方基地旁补一座电厂，保证前置条件显式成立
{
  const { updatePower: up133 } = await import('../src/sim/economy.js');
  up133(world);
  if (world.power.enemy.supply - world.power.enemy.demand < 60) {
    const ey133 = world.buildingsOf('enemy').find(b => b.type === 'yard');
    const esp133 = freeSpotN(ey133 ? ey133.tx : 80, ey133 ? ey133.ty : 15, 2);
    if (esp133) { world.addBuilding('enemy', 'power', esp133.tx, esp133.ty); up133(world); }
  }
}
const tv1 = world.addUnit('player', 'cheetah', sp3.tx + 1.5, sp3.ty + 3.5);
const tv2 = world.addUnit('player', 'cheetah', sp3.tx + 3.5, sp3.ty + 3.5);
tv1.order = { type: 'hold', x: tv1.x, y: tv1.y };
tv2.order = { type: 'hold', x: tv2.x, y: tv2.y };
const th1 = tv1.hp, th2 = tv2.hp;
let sawStun = false;
for (let i = 0; i < 300 && !(tv1.hp < th1 && tv2.hp < th2); i++) {
  world.tick();
  if (tv1.stun > 0 || tv2.stun > 0) sawStun = true;
}
check('磁暴线圈命中主目标', tv1.hp < th1 || tv2.hp < th2,
  `hp ${Math.round(th1)}/${Math.round(th2)} -> ${Math.round(tv1.hp)}/${Math.round(tv2.hp)}`);
check('磁暴链式电弧跳到第二个目标', tv1.hp < th1 && tv2.hp < th2);
check('磁暴麻痹目标（僵直）', sawStun || tv1.stun > 0 || tv2.stun > 0);
tv1.hp = 0; world.killEntity(tv1); tv2.hp = 0; world.killEntity(tv2);
tesla.hp = 0; world.killEntity(tesla);

// 13.4 光棱坦克折射束：一束打双目标
const sp4 = freeSpotN(48, 40, 1);
const prismT = world.addUnit('player', 'prism', sp4.tx + 0.5, sp4.ty + 0.5);
prismT.order = { type: 'hold', x: prismT.x, y: prismT.y };
const pe1 = world.addUnit('enemy', 'tyrant', sp4.tx + 3.5, sp4.ty + 0.5);
const pe2 = world.addUnit('enemy', 'tyrant', sp4.tx + 5.5, sp4.ty + 0.5);
pe1.order = { type: 'hold', x: pe1.x, y: pe1.y };
pe2.order = { type: 'hold', x: pe2.x, y: pe2.y };
const peh1 = pe1.hp, peh2 = pe2.hp;
for (let i = 0; i < 300 && !(pe1.hp < peh1 && pe2.hp < peh2); i++) world.tick();
check('光棱折射束一束打双目标', pe1.hp < peh1 && pe2.hp < peh2,
  `hp ${Math.round(peh1)}/${Math.round(peh2)} -> ${Math.round(pe1.hp)}/${Math.round(pe2.hp)}`);
pe1.hp = 0; world.killEntity(pe1); pe2.hp = 0; world.killEntity(pe2);
prismT.hp = 0; world.killEntity(prismT);

// 13.5 幻影坦克伪装（静止时敌人无法索敌）
const sp5 = freeSpotN(52, 46, 1);
const mir = world.addUnit('player', 'mirage', sp5.tx + 0.5, sp5.ty + 0.5);
mir.cooldown = 5000; // 闭火隔离“开火现形”
const mirFoe = world.addUnit('enemy', 'tyrant', sp5.tx + 4.5, sp5.ty + 0.5);
mirFoe.order = { type: 'idle' }; mirFoe.path = null;
for (let i = 0; i < 100; i++) world.tick();
check('幻影坦克伪装：远处敌人无法索敌', mirFoe.targetId !== mir.id, `target=${mirFoe.targetId}`);
world.killEntity(mir); world.killEntity(mirFoe);

// 13.6 基洛夫飞艇：飞行接近并投弹
const sp6 = freeSpot2x2(46, 64);
const kTgt = world.addBuilding('player', 'power', sp6.tx, sp6.ty);
const kirov = world.addUnit('enemy', 'kirov', sp6.tx + 0.5, sp6.ty + 5);
kirov.order = { type: 'attack', targetId: kTgt.id };
kirov.targetId = kTgt.id;
const kthp = kTgt.hp;
for (let i = 0; i < 500 && kTgt.hp >= kthp; i++) world.tick();
check('基洛夫飞艇飞行投弹伤害建筑', kTgt.hp < kthp, `hp ${kthp} -> ${Math.round(kTgt.hp)}`);

// 13.7 天启坦克双联导弹可对空
const sp7 = freeSpot2x2(54, 64);
const apoc = world.addUnit('enemy', 'apoc', sp7.tx + 0.5, sp7.ty + 0.5);
apoc.order = { type: 'idle' }; apoc.path = null;
const drone = world.addUnit('player', 'ghost', sp7.tx + 2.5, sp7.ty + 2.5);
drone.order = { type: 'idle' }; drone.path = null;
for (let i = 0; i < 180; i++) world.tick();
check('天启坦克双联导弹可对空', drone.hp < drone.maxHp, `ghost hp ${Math.round(drone.hp)}/${drone.maxHp}`);

// —— 阶段14：v8 审查修复回归（远距离攻击追击 / 跨格编队分离） ——
// 14.1 右键点名远处敌人：attack 指令必须保持并立即追击（修复前 1.4 倍射程校验会吞掉指令）
{
  const spot = freeSpotN(30, 40, 2);
  const chaser = world.addUnit('player', 'cheetah', spot.tx + 0.5, spot.ty + 0.5);
  const prey = world.addUnit('enemy', 'tyrant', spot.tx + 14.5, spot.ty + 0.5);
  prey.order = { type: 'idle' }; prey.path = null; prey.stun = 0;
  world.issueCommand('player', { type: 'attack', ids: [chaser.id], targetId: prey.id });
  const sx = chaser.x;
  for (let i = 0; i < 5; i++) world.tick();
  const keepsTarget = chaser.order?.type === 'attack' && chaser.targetId === prey.id;
  for (let i = 0; i < 120 && chaser.targetId === prey.id; i++) world.tick();
  const closedIn = Math.abs(chaser.x - prey.x) < 6.5; // 射程 5.5 + 缓冲：追到位才会开火
  check('远距离 attack 点名保持目标不丢失', keepsTarget, `order=${chaser.order?.type} target=${chaser.targetId}`);
  check('远距离 attack 点名立即追击到位', closedIn && Math.abs(chaser.x - sx) > 4,
    `moved ${Math.abs(chaser.x - sx).toFixed(1)} → dist ${Math.abs(chaser.x - prey.x).toFixed(1)}`);
  chaser.hp = 0; world.killEntity(chaser);
  prey.hp = 0; world.killEntity(prey);
}
// 14.2 跨格线重叠单位也要被分离（修复前空间哈希只查同格，格线两侧永远不推开）
{
  const spot = freeSpotN(20, 40, 2);
  const a = world.addUnit('player', 'cheetah', spot.tx + 0.49, spot.ty + 0.5);
  const b = world.addUnit('player', 'cheetah', spot.tx + 0.51, spot.ty + 0.5);
  a.order = { type: 'idle' }; a.path = null;
  b.order = { type: 'idle' }; b.path = null;
  const d0 = Math.hypot(a.x - b.x, a.y - b.y);
  for (let i = 0; i < 40; i++) world.tick();
  const d1 = Math.hypot(a.x - b.x, a.y - b.y);
  check('跨格线重叠单位被分离推开', d1 > d0 + 0.04, `${d0.toFixed(3)} -> ${d1.toFixed(3)}`);
  world.killEntity(a); world.killEntity(b);
}
// 14.3 卖建筑回款并产生入账事件（X 键反馈闭环）
{
  world.credits.player = 5000;
  const spot = freeSpotN(24, 44, 2);
  const pw = world.addBuilding('player', 'power', spot.tx, spot.ty);
  const before = world.credits.player;
  const evBefore = world.events.length;
  check('变卖建筑回款一半造价', world.issueCommand('player', { type: 'sell', id: pw.id }) === true
    && world.credits.player === before + 300 && !world.entities.has(pw.id),
    `$${before} -> $${world.credits.player}`);
  check('变卖建筑产生入账事件（金币音/飘字）', world.events.some(e => e.type === 'deposit') || world.events.length > evBefore);
}

// —— 阶段15：v8 第二轮审查修复回归（守备队保留 / MCV 展开推开单位 / 飞行枪口焰高度） ——
// 15.1 AI 进攻波绝不调动 hold/guard 守备队（修复前守备驻军被一波带空）
{
  const w3 = createSkirmish(777);
  const ai3 = new Commander(w3, 'enemy', 'normal');
  for (let i = 0; i < 8; i++) {
    const u = w3.addUnit('enemy', 'tyrant', 80 + (i % 4) * 1.2, 20 + Math.floor(i / 4) * 2);
    u.path = null;
  }
  const holders = w3.unitsOf('enemy').slice(-2);
  w3.issueCommand('enemy', { type: 'hold', ids: holders.map(u => u.id) });
  ai3.waveCd = 0; ai3.waveNo = 0;
  ai3.launchWaves();
  check('AI 波次不拉走固守守备队', holders.every(u => w3.entities.get(u.id)?.order?.type === 'hold'),
    `orders=${holders.map(u => w3.entities.get(u.id)?.order?.type).join(',')}`);
  check('AI 波次正常发起（空闲部队被调动）', w3.unitsOf('enemy').some(u => u.order?.type === 'attackmove'));
}
// 15.2 MCV 展开前推开脚印内单位（修复前单位被落成的基地罩住卡死）
{
  const dsp = freeSpotN(36, 66, 3);
  const mcv2 = world.addUnit('player', 'mcv', dsp.tx + 1.5, dsp.ty + 1.5);
  const squatter = world.addUnit('player', 'rifle', dsp.tx + 1.5, dsp.ty + 1.5);
  world.issueCommand('player', { type: 'deploy', ids: [mcv2.id] });
  const newYard = world.buildingsOf('player').find(b => b.type === 'yard' && b.tx === dsp.tx && b.ty === dsp.ty);
  check('MCV 就地展开成功', !!newYard);
  const inside = squatter.x >= dsp.tx && squatter.x <= dsp.tx + 3 && squatter.y >= dsp.ty && squatter.y <= dsp.ty + 3;
  check('展开脚印单位被推出（不被罩进建筑）', !inside && !world.isBlocked(Math.floor(squatter.x), Math.floor(squatter.y)),
    `at ${squatter.x.toFixed(1)},${squatter.y.toFixed(1)}`);
  world.killEntity(squatter);
  if (newYard) world.killEntity(newYard);
}
// 15.3 飞行单位开火枪口焰携带飞行高度（修复前喷在自己脚下的地面上）
{
  const gsp = freeSpotN(44, 52, 1);
  const gh = world.addUnit('player', 'ghost', gsp.tx + 0.5, gsp.ty + 0.5);
  const gtgt = world.addUnit('enemy', 'rifle', gsp.tx + 3.5, gsp.ty + 0.5);
  gh.order = { type: 'attack', targetId: gtgt.id };
  gh.targetId = gtgt.id;
  world.tick();
  const mz = world.fx.find(f => f.type === 'muzzle' && Math.abs(f.x - gh.x) < 1 && Math.abs(f.y - gh.y) < 1);
  check('飞行单位枪口焰在飞行高度（不喷地面）', !!mz && mz.alt >= 2, `alt=${mz?.alt}`);
  world.killEntity(gh); world.killEntity(gtgt);
}

// —— 阶段16：v8 第三轮审查修复回归（同 tick 死者停摆） ——
{
  // 独立世界做确定性先手对决：插入顺序保证玩家坦克先结算并击杀敌坦克，
  // 死者在本 tick 轮到时绝不能再开火（修复前快照迭代会让死者反打一发）
  const w4 = createSkirmish(888);
  const dsp = (() => {
    for (let r = 0; r < 24; r++) {
      for (let ty = 56 - r; ty <= 56 + r; ty++) {
        for (let tx = 28 - r; tx <= 28 + r; tx++) {
          let ok = true;
          for (let dy = -1; dy <= 3 && ok; dy++)
            for (let dx = -1; dx <= 3 && ok; dx++)
              if (!w4.inBounds(tx + dx, ty + dy) || w4.bgrid[w4.idx(tx + dx, ty + dy)] !== -1) ok = false;
          if (!ok) continue;
          for (let dy = 0; dy < 2; dy++)
            for (let dx = 0; dx < 2; dx++) w4.tiles[w4.idx(tx + dx, ty + dy)] = TT.GRASS;
          return { tx, ty };
        }
      }
    }
    return null;
  })();
  const shooter = w4.addUnit('player', 'aurora', dsp.tx + 0.5, dsp.ty + 0.5);
  const victimE = w4.addUnit('enemy', 'tyrant', dsp.tx + 3.5, dsp.ty + 0.5);
  shooter.order = { type: 'attack', targetId: victimE.id };
  shooter.targetId = victimE.id;
  victimE.order = { type: 'attack', targetId: shooter.id };
  victimE.targetId = shooter.id;
  victimE.cooldown = 1; // 再晚 1 tick 就开火：若死者不停摆，本 tick 轮到它时恰好会打出炮弹
  victimE.hp = 40; // 极光粒子光束 95×重甲1.0 即时命中必杀
  w4.tick();
  for (let i = 0; i < 12; i++) w4.tick(); // 若有死者炮弹，此刻早已命中
  check('同 tick 被击杀的实体立即停摆（死者不再开火）', victimE.dead && shooter.hp === shooter.maxHp,
    `shooterHp ${shooter.hp}/${shooter.maxHp} victimDead=${!!victimE.dead}`);
}

// —— 阶段17：v8 第四轮审查修复回归（矿车被打先卸货） ——
{
  const fw = createSkirmish(999);
  const harv2 = fw.unitsOf('player').find(u => u.type === 'harvester');
  harv2.load = 700; // 满载
  harv2.x = 20; harv2.y = 70;
  const foe9 = fw.addUnit('enemy', 'rifle', 20.5, 70.5);
  const { applyDamage: ad9 } = await import('../src/sim/combat.js');
  ad9(fw, harv2, 5, 'bullet', foe9);
  check('矿车被打逃向精炼厂卸货（不是带着矿去采矿）', harv2.harvest?.state === 'toRefinery',
    `state=${harv2.harvest?.state}`);
  for (let i = 0; i < 1500 && (harv2.load || 0) > 0 && !fw.winner; i++) fw.tick();
  check('逃亡矿车卸货完成（load 清零，无双倍入账）', (harv2.load || 0) === 0, `load=${harv2.load}`);
}

// —— 阶段18：v8 第六轮审查回归（超武充能完毕提示） ——
{
  world.upgrades.player.owned.add('super');
  world.superCd.player = 1;
  world.tick();
  check('超武充能完毕有文字+声音提示', world.superCd.player === 0
    && world.messages.some(m => m.text.includes('充能完毕'))
    && world.events.some(e => e.type === 'ready'));
}

// —— 阶段19：v8 第七轮审查回归（AI 疏散轨道打击 / 单位不出界） ——
{
  const w5 = createSkirmish(555);
  const ai5 = new Commander(w5, 'enemy', 'normal');
  const t9 = w5.unitsOf('enemy').find(u => u.weapon);
  t9.x = 40; t9.y = 40; t9.order = { type: 'idle' }; t9.path = null;
  w5.upgrades.player.owned.add('super');
  w5.issueCommand('player', { type: 'superstrike', x: 40, y: 40 });
  const d0 = Math.hypot(t9.x - 40, t9.y - 40);
  for (let i = 0; i < 40; i++) { w5.tick(); ai5.tick(); } // 两次决策窗口 + 世界推进让疏散走起来
  const d1 = Math.hypot(t9.x - 40, t9.y - 40);
  check('AI 预警期疏散轨道打击落点部队', t9.order?.type === 'move' && (d1 > d0 || Math.hypot(t9.x - 40, t9.y - 40) > 2),
    `order=${t9.order?.type} dist ${d0.toFixed(1)} -> ${Math.hypot(t9.x - 40, t9.y - 40).toFixed(1)}`);
}
{
  const edge = world.addUnit('player', 'cheetah', 3.5, 3.5);
  world.issueCommand('player', { type: 'move', ids: [edge.id], x: -20, y: -20 });
  for (let i = 0; i < 300; i++) world.tick();
  check('单位不会走出地图边界', edge.x >= 0 && edge.y >= 0 && edge.x <= 96 && edge.y <= 96,
    `at ${edge.x.toFixed(1)},${edge.y.toFixed(1)}`);
  world.killEntity(edge);
}

// —— 阶段20：v8 第九轮审查回归（阵营专属科技 / 武器专属火力） ——
{
  check('阵营门：玩家无法研发磁暴过载、AI 无法研发聚焦透镜',
    world.canProduce('player', 'overload').reason === '阵营限定'
    && world.canProduce('enemy', 'lens').reason === '阵营限定');
  // 研发聚焦透镜 → 光棱一跳伤害恰好 62×1.25=77.5（重甲 1.0），普通坦克武器不吃加成
  world.credits.player = 20000;
  world.issueCommand('player', { type: 'produce', item: 'lens' });
  for (let i = 0; i < 1500 && !world.upgrades.player.owned.has('lens'); i++) world.tick();
  check('聚焦透镜研发完成（wf 表登记）', world.upgrades.player.owned.has('lens')
    && world.upgrades.player.wf?.prismW === 1.25
    && world.upgrades.player.wf?.teslaW === undefined,
    `prismW=${world.upgrades.player.wf?.prismW}`);
  const lsp = freeSpotN(58, 40, 1);
  const lp = world.addUnit('player', 'prism', lsp.tx + 0.5, lsp.ty + 0.5);
  lp.order = { type: 'hold', x: lp.x, y: lp.y };
  const lt = world.addUnit('enemy', 'tyrant', lsp.tx + 3.5, lsp.ty + 0.5);
  lt.order = { type: 'hold', x: lt.x, y: lt.y };
  const lhp0 = lt.hp;
  for (let i = 0; i < 200 && lt.hp >= lhp0; i++) world.tick();
  const dealt = lhp0 - lt.hp;
  const expect = 62 * world.upgrades.player.fire * world.upgrades.player.wf.prismW; // 全局火力 × 武器专属
  check('聚焦透镜光棱伤害 +25% 数值精确', Math.abs(dealt - expect) < 1.5,
    `dealt=${dealt.toFixed(1)} expect=${expect.toFixed(1)}`);
  world.killEntity(lp); world.killEntity(lt);
}

// —— 阶段21：v8 第十一轮审查回归（敌方飞行单位首次视野预警） ——
{
  const w6 = createSkirmish(666);
  const k9 = w6.addUnit('enemy', 'kirov', 13.5, 80.5); // 玩家基地初始坦克正上（视野内）
  w6.updateFog();
  check('敌方基洛夫首次进入视野触发防空预警', w6.messages.some(m => m.text.includes('基洛夫'))
    && w6.announcedFly?.has(k9.id)
    && w6.alerts.some(a => a.side === 'player'));
  w6.messages.length = 0;
  w6.alerts.length = 0;
  w6.updateFog(); // 再刷新不重复播报
  check('同一目标只播报一次', !w6.messages.some(m => m.text.includes('基洛夫')));
}

// —— 阶段22：v8 第十二轮审查回归（轨道炮击杀计入战报） ——
{
  world.superCd.player = 0;
  const killSpot = freeSpotN(50, 30, 1);
  const victim9 = world.addUnit('enemy', 'rifle', killSpot.tx + 0.5, killSpot.ty + 0.5);
  const kills9 = world.stats.player.kills;
  world.issueCommand('player', { type: 'superstrike', x: killSpot.tx + 0.5, y: killSpot.ty + 0.5 });
  for (let i = 0; i < 60; i++) world.tick();
  check('轨道炮击杀计入战报（伪击杀方带阵营）', victim9.dead && world.stats.player.kills >= kills9 + 1,
    `kills ${kills9} -> ${world.stats.player.kills}`);
}

// —— 阶段23：v8 第十四轮审查回归（集火残血微操） ——
{
  const w7 = createSkirmish(7777);
  // 先清场再布阵：地图种子地形有树/岩，出生吸附会把单位挪离预设距离
  for (let ty = 38; ty <= 42; ty++)
    for (let tx = 27; tx <= 36; tx++)
      if (w7.inBounds(tx, ty)) { w7.tiles[w7.idx(tx, ty)] = TT.GRASS; w7.ore[w7.idx(tx, ty)] = 0; }
  const shooter7 = w7.addUnit('player', 'cheetah', 30.5, 40.5);
  shooter7.order = { type: 'hold', x: 30.5, y: 40.5 };
  const healthy7 = w7.addUnit('enemy', 'tyrant', 33.5, 40.5); // 距离 3 满血
  const wounded7 = w7.addUnit('enemy', 'tyrant', 34.5, 40.5); // 距离 4 残血
  wounded7.hp = wounded7.maxHp * 0.2;
  healthy7.order = { type: 'idle' }; healthy7.path = null;
  wounded7.order = { type: 'idle' }; wounded7.path = null;
  for (let i = 0; i < 12 && shooter7.targetId == null; i++) w7.tick();
  check('索敌集火残血（更远的残血优先于满血）', shooter7.targetId === wounded7.id,
    `target=${shooter7.targetId === wounded7.id ? 'wounded' : shooter7.targetId === healthy7.id ? 'healthy' : 'none'}`);
  w7.killEntity(shooter7); w7.killEntity(healthy7); w7.killEntity(wounded7);
}

// —— 阶段24：v8 第十六轮审查回归（AI 经济骚扰 / 多中立站分兵） ——
{
  const w8 = createSkirmish(8888);
  const ai8 = new Commander(w8, 'enemy', 'normal');
  const harv8 = w8.unitsOf('player').find(u => u.type === 'harvester');
  const h1 = w8.addUnit('enemy', 'hunter', harv8.x + 3.5, harv8.y - 2.5);
  const h2 = w8.addUnit('enemy', 'hunter', harv8.x + 4.5, harv8.y - 2.5);
  h1.order = { type: 'idle' }; h2.order = { type: 'idle' };
  ai8.harassCd = 0;
  for (let i = 0; i < 16; i++) ai8.tick();
  check('AI 经济骚扰：双猎手点名玩家矿车', h1.order?.type === 'attack' && h2.order?.type === 'attack'
    && w8.entities.get(h1.targetId) === harv8,
    `orders=${h1.order?.type}/${h2.order?.type}`);
  w8.killEntity(h1); w8.killEntity(h2);
}
{
  const w9 = createSkirmish(9999);
  const ai9 = new Commander(w9, 'enemy', 'normal');
  const ops = [...w9.entities.values()].filter(e => e.type === 'outpost');
  ops[0].side = 'enemy'; // AI 已占其一
  const eng = w9.addUnit('enemy', 'engineer', ops[1].x + 1, ops[1].y + 2);
  for (let i = 0; i < 16; i++) ai9.tick();
  check('AI 分兵占领第二座中立站（已占其一不再躺平）', eng.order?.type === 'capture',
    `order=${eng.order?.type}`);
}

// —— 阶段25：v8 第十八轮审查回归（装甲工事 / 战报维度 / 远程梯队） ——
{
  // 装甲工事：建筑承伤 ÷1.3（约 -23%）
  world.upgrades.player.barmor = 1 / 1.3;
  const bsp = freeSpotN(46, 30, 2);
  const pw18 = world.addBuilding('player', 'power', bsp.tx, bsp.ty);
  const hpB = pw18.hp;
  const { applyDamage: ad18 } = await import('../src/sim/combat.js');
  ad18(world, pw18, 100, 'shell', null);
  const dealtB = hpB - pw18.hp;
  check('装甲工事：建筑承伤 -23%（100 → 77）', Math.abs(dealtB - 100 / 1.3) < 1.2,
    `dealt=${dealtB.toFixed(1)} expect=${(100 / 1.3).toFixed(1)}`);
  world.upgrades.player.barmor = 1; // 还原
  world.killEntity(pw18);
  // 复合装甲回归：承伤倍率为乘法语义（修复前除法把 -17% 写成 +20% 增伤）
  world.upgrades.player.armor = 1 / 1.2;
  const cu = world.addUnit('player', 'tyrant', 46.5, 33.5);
  const hpC = cu.hp;
  ad18(world, cu, 100, 'shell', null);
  check('复合装甲：单位承伤 -17%（乘法语义）', Math.abs((hpC - cu.hp) - 100 * (1 / 1.2)) < 1.2,
    `dealt=${(hpC - cu.hp).toFixed(1)} expect=${(100 / 1.2).toFixed(1)}`);
  world.upgrades.player.armor = 1;
  world.killEntity(cu);
  // 战报新维度：本局长跑后采矿总量与超武发射均有累计
  check('战报统计：采矿总量已累计', (world.stats.player.mined ?? 0) > 0,
    `mined=$${world.stats.player.mined}`);
  check('战报统计：超武发射次数已累计', (world.stats.player.superFired ?? 0) >= 1,
    `fired=${world.stats.player.superFired}`);
}
{
  // 远程梯队保持：AI 火箭炮在 attackmove 中被调到近战梯队后方架设位
  const wa = createSkirmish(4242);
  const aia = new Commander(wa, 'enemy', 'normal');
  const ml = wa.addUnit('enemy', 'mlrs', 40.5, 44.5);
  ml.order = { type: 'attackmove', x: 20, y: 60 };
  const melee = wa.addUnit('enemy', 'tyrant', 30.5, 50.5);
  melee.order = { type: 'attackmove', x: 20, y: 60 };
  aia.escortN = 0;
  for (let i = 0; i < 16; i++) aia.tick();
  check('AI 远程梯队跟随近战架设（attackmove 保持）', ml.order?.type === 'attackmove'
    && Math.hypot(ml.x - (melee.x + (wa.buildingsOf('enemy')[0].x - melee.x) * 0.31),
      ml.y - (melee.y + (wa.buildingsOf('enemy')[0].y - melee.y) * 0.31)) < 12,
    `mlrs order=${ml.order?.type}`);
  wa.killEntity(ml); wa.killEntity(melee);
}

// —— 阶段26：v8 第十九轮审查回归（电力恢复提示 / 射程死区收紧） ——
{
  // 电力不足→恢复：摘掉全部电厂触发低电，归还后触发恢复提示
  const { BUILDINGS: BUILDINGS_P } = await import('../src/config.js');
  const { updatePower: up19 } = await import('../src/sim/economy.js');
  const plants = [...world.entities.values()].filter(e => e.kind === 'building' && e.side === 'player' && (BUILDINGS_P[e.type]?.power || 0) > 0);
  plants.forEach(p => world.entities.delete(p.id));
  world.messages.length = 0;
  up19(world);
  const hadLow = world.messages.some(m => m.text.includes('电力不足'));
  plants.forEach(p => world.entities.set(p.id, p)); // 归还电厂
  world.messages.length = 0;
  up19(world);
  check('电力不足→恢复均有提示', hadLow && world.messages.some(m => m.text.includes('电力供应已恢复')),
    `low=${hadLow} recover=${world.messages.some(m => m.text.includes('恢复'))}`);
}
{
  // 射程死区收紧：固守单位在目标脱离射程后立刻丢弃重扫（不再卡 1.4 倍死区）
  const wz = createSkirmish(1919);
  const holderZ = wz.addUnit('player', 'cheetah', 40.5, 40.5);
  holderZ.order = { type: 'hold', x: 40.5, y: 40.5 };
  const runnerZ = wz.addUnit('enemy', 'rifle', 43.5, 40.5); // 先入射程
  runnerZ.order = { type: 'idle' }; runnerZ.path = null;
  for (let i = 0; i < 12; i++) wz.tick();
  const engaged = holderZ.targetId === runnerZ.id;
  runnerZ.x = 47.5; // 拉到 7 格（射程 5.5 外、1.05×5.5=5.8 外）
  runnerZ.y = 40.5;
  for (let i = 0; i < 14; i++) wz.tick(); // scanCd 10 内必重扫
  check('目标脱离射程后固守单位立即转火（死区收紧）', engaged && holderZ.targetId !== runnerZ.id,
    `engaged=${engaged} target=${holderZ.targetId === runnerZ.id ? 'stale' : holderZ.targetId}`);
  wz.killEntity(holderZ); wz.killEntity(runnerZ);
}

// —— 阶段27：v8 第二十轮审查回归（击毁价值 / 晋升闪白） ——
{
  const kv = world.addUnit('enemy', 'rifle', 24.5, 30.5);
  kv.hp = 1;
  const kvKiller = world.unitsOf('player').find(u => u.weapon && u.level === 0) || world.addUnit('player', 'cheetah', 25.5, 31.5);
  const kvBefore = world.stats.player.killsValue ?? 0;
  const lvBefore = kvKiller.level;
  const { applyDamage: ad27 } = await import('../src/sim/combat.js');
  ad27(world, kv, 10, 'shell', kvKiller);
  check('击毁价值计入战报（150 杀记 $150）', (world.stats.player.killsValue ?? 0) >= kvBefore + 150,
    `$${kvBefore} -> $${world.stats.player.killsValue}`);
  kvKiller.xp = 0; kvKiller.level = lvBefore; // 清干净晋升状态不影响后续
}
{
  const pv = world.addUnit('player', 'rifle', 26.5, 30.5);
  const pvLevel = pv.level;
  world.addXp(pv, 300);
  check('晋升瞬间模型闪白（flash 窗口）', pv.level > pvLevel && pv.flash > 0,
    `level=${pv.level} flash=${pv.flash}`);
  world.killEntity(pv);
}

// —— 阶段28：v9 第二轮审查回归（建筑挂机维修 / 取消订单联动撤放置） ——
{
  // 挂机维修：受损建筑 R 开关后回血+扣费，修满自动停（放基地旁安全区，兼容随机地图）
  world.credits.player = 8000;
  const yard28 = world.buildingsOf('player').find(b => b.type === 'yard');
  const rsp28 = freeSpotN(yard28.tx + 13, yard28.ty - 8, 2);
  const pw28 = world.addBuilding('player', 'power', rsp28.tx, rsp28.ty);
  pw28.hp = pw28.maxHp * 0.4;
  world.issueCommand('player', { type: 'repairBuilding', id: pw28.id });
  check('建筑挂机维修开关生效', pw28.repairSelf === true);
  const hp28 = pw28.hp;
  for (let i = 0; i < 1600 && pw28.hp < pw28.maxHp; i++) world.tick();
  check('挂机维修修满（$0.5/HP 同修理厂速率）', pw28.hp >= pw28.maxHp && pw28.hp > hp28,
    `hp ${Math.round(hp28)} -> ${Math.round(pw28.hp)}/${pw28.maxHp}`);
  world.issueCommand('player', { type: 'repairBuilding', id: pw28.id });
  check('修满后再按关闭维修', pw28.repairSelf === false);
  world.killEntity(pw28);
}
{
  // 取消生产订单联动撤放置：堵住"退款后免费放置"漏洞
  world.credits.player = 9000;
  world.issueCommand('player', { type: 'produce', item: 'barracks' });
  for (let i = 0; i < 900 && world.sides.player.placing !== 'barracks'; i++) world.tick();
  const placingReady = world.sides.player.placing === 'barracks';
  world.issueCommand('player', { type: 'cancelProduce', item: 'barracks' });
  check('取消订单联动撤除放置状态（堵免费放置漏洞）', placingReady
    && world.sides.player.placing !== 'barracks',
    `placingReady=${placingReady} placingNow=${world.sides.player.placing}`);
}


// —— 阶段29：未来战争单位（空天航母 / 浮空炮艇 / 阵营门） ——
check('阵营门：玩家无法生产空天航母、AI 无法生产浮空炮艇',
  world.canProduce('player', 'carrier').reason === '阵营限定'
  && world.canProduce('enemy', 'gunship').reason === '阵营限定');
{
  // 浮空炮艇等离子重炮：对地溅射波及第二目标
  const gsp = freeSpotN(56, 34, 1);
  const gs = world.addUnit('player', 'gunship', gsp.tx + 0.5, gsp.ty + 0.5);
  gs.order = { type: 'hold', x: gs.x, y: gs.y };
  const t1 = world.addUnit('enemy', 'tyrant', gsp.tx + 3.5, gsp.ty + 0.5);
  const t2 = world.addUnit('enemy', 'tyrant', gsp.tx + 4.0, gsp.ty + 0.5); // 0.5 格间隔：落点在 0.7 溅射半径内（0.7 恰在浮点边界会被裁）
  t1.order = { type: 'idle' }; t1.path = null;
  t2.order = { type: 'idle' }; t2.path = null;
  const t2h0 = t2.hp;
  for (let i = 0; i < 300 && t2.hp >= t2h0; i++) world.tick();
  check('浮空炮艇等离子溅射波及邻接目标', t1.hp < t1.maxHp && t2.hp < t2h0,
    `t1=${Math.round(t1.hp)}/${t1.maxHp} t2=${Math.round(t2.hp)}/${t2.maxHp}`);
  world.killEntity(gs); world.killEntity(t1); world.killEntity(t2);
}
{
  // 空天航母舰载自爆机群：三连弹幕 + 命中建筑
  const csp = freeSpot2x2(44, 58);
  const bTarget = world.addBuilding('player', 'power', csp.tx, csp.ty);
  const cvt = world.addUnit('enemy', 'carrier', csp.tx + 0.5, csp.ty + 8); // 8 格距离：弹幕 3 机同空域（近距会逐发落地错开）
  cvt.order = { type: 'attack' };
  cvt.targetId = bTarget.id;
  let maxProj = 0;
  const bhp0 = bTarget.hp;
  for (let i = 0; i < 400 && bTarget.hp >= bhp0; i++) { world.tick(); maxProj = Math.max(maxProj, world.projectiles.length); }
  check('空天航母舰载机群弹幕并命中目标', maxProj >= 3 && bTarget.hp < bhp0,
    `maxProj=${maxProj} hp ${Math.round(bhp0)} -> ${Math.round(bTarget.hp)}`);
  world.killEntity(cvt);
  if (!bTarget.dead) world.killEntity(bTarget);
}

// —— 阶段30：E2E 试玩问题归零回归（轮42：P0×3 + P1×4 + P2×4，共 11 项修复锁定） ——
{
  // 30.1 P0-1 残留目标清理：目标实体被删除后 attackmove 不再永久挂机（2 tick 内清零+重寻路）
  const w30 = createSkirmish(424242);
  const a30 = w30.addUnit('player', 'cheetah', 20.5, 60.5);
  const foe30 = w30.addUnit('enemy', 'tyrant', 60.5, 30.5);
  w30.issueCommand('player', { type: 'attackmove', ids: [a30.id], x: 60, y: 30 });
  a30.targetId = foe30.id; // 模拟接敌瞬间目标被击毁（killEntity 从 map 移除）
  w30.killEntity(foe30, a30);
  a30.path = null;
  w30.tick(); w30.tick();
  check('P0-1残留目标清理（阵亡目标不阻塞重寻路）', a30.targetId == null && !!a30.path,
    `target=${a30.targetId} path=${a30.path ? a30.path.length : a30.path}`);
}
{
  // 30.2 P0-1 停摆看门狗：45 tick 无位移强制重寻路
  const w31 = createSkirmish(434343);
  const a31 = w31.addUnit('player', 'cheetah', 20.5, 60.5);
  w31.issueCommand('player', { type: 'attackmove', ids: [a31.id], x: 80, y: 20 });
  a31.path = null; a31.targetId = null;
  a31.stallX = a31.x; a31.stallY = a31.y; a31.stallN = 44;
  w31.tick();
  check('P0-1停摆看门狗（45tick无位移强制重寻路）', !!a31.path,
    `path=${a31.path ? a31.path.length : a31.path}`);
}
{
  // 30.3 P0-2 精炼厂被毁广播：矿车抱矿待命不再静默
  const w32 = createSkirmish(444444);
  for (const b of w32.buildingsOf('player').filter(b => b.type === 'refinery')) w32.killEntity(b);
  const h32 = w32.unitsOf('player').find(u => u.type === 'harvester');
  h32.load = 700;
  h32.harvest = { state: 'toRefinery', refId: -999, oreTx: 0, oreTy: 0, timer: 0 };
  h32.order = { type: 'harvest' };
  w32.messages.length = 0;
  w32.tick();
  check('P0-2精炼厂被毁广播（矿车抱矿待命不再静默）', h32.harvest.state === 'idle'
    && w32.messages.some(m => m.text.includes('精炼厂')), `state=${h32.harvest?.state}`);
}
{
  // 30.4 P0-2 物流超时自愈：toRefinery 卡死 600 tick 触发重寻路+提示
  const w41 = createSkirmish(535353);
  const h41 = w41.unitsOf('player').find(u => u.type === 'harvester');
  const ref41 = w41.buildingsOf('player').find(b => b.type === 'refinery');
  h41.load = 700;
  h41.x = ref41.x + 12; h41.y = ref41.y; h41.path = null;
  h41.harvest = { state: 'toRefinery', refId: ref41.id, oreTx: 0, oreTy: 0, timer: 0, stallN: 599, stallX: h41.x, stallY: h41.y };
  h41.order = { type: 'harvest' };
  w41.messages.length = 0;
  w41.tick();
  check('P0-2物流超时自愈（600tick重寻路不断线）', !!h41.path && w41.messages.some(m => m.text.includes('重新规划')),
    `path=${h41.path ? h41.path.length : h41.path}`);
}
{
  // 30.5 P1-5 经济断档告警：60s 无入账且矿车全灭 → 提示补矿车
  const w33 = createSkirmish(454545);
  for (const u of w33.unitsOf('player').filter(u => u.type === 'harvester')) w33.killEntity(u);
  w33.lastMineTick = { player: 0, enemy: 0 };
  w33.tickCount = 10079; // 下一 tick=10080，命中 %90 告警窗口
  w33.messages.length = 0;
  w33.tick();
  check('P1-5经济断档告警（60s无入账提示补矿车）', w33.messages.some(m => m.text.includes('采矿线中断')),
    `msgs=${w33.messages.map(m => m.text.slice(0, 14)).join('|')}`);
}
{
  // 30.6 P1-4 雷达预警：AI 波次出发 + 玩家有雷达站 → 播报+警报+小地图方向
  const w34 = createSkirmish(464646);
  const yard34 = w34.buildingsOf('player').find(b => b.type === 'yard');
  let rsp34 = null;
  for (let r = 2; r <= 12 && !rsp34; r++) for (let dy = -r; dy <= r && !rsp34; dy++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
    if (w34.canPlace('player', 'radar', yard34.tx + dx, yard34.ty + dy)) { rsp34 = { tx: yard34.tx + dx, ty: yard34.ty + dy }; break; }
  }
  w34.addBuilding('player', 'radar', rsp34.tx, rsp34.ty);
  w34.lastMineTick = { player: 999999, enemy: 999999 }; // 压住经济告警串台
  w34.tickCount = 10079; // 下一 tick=10080，命中 %15 预警窗口（10080%15==0）
  w34.lastEnemyWaveTick = 10080 - 5;
  w34.lastWaveX = 60; w34.lastWaveY = 40;
  w34.messages.length = 0; w34.events.length = 0;
  w34.tick();
  check('P1-4雷达预警（波次出发播报+小地图方向）', w34.messages.some(m => m.text.includes('雷达预警'))
    && w34.events.some(e => e.type === 'siren') && w34.alerts.some(a => a.side === 'player'),
    `msgs=${w34.messages.map(m => m.text.slice(0, 14)).join('|')}`);
}
{
  // 30.7 P0-3 空放置提示：placing 未就绪时点地图不再静默
  const w35 = createSkirmish(474747);
  w35.sides.player.placing = null;
  w35.messages.length = 0;
  const r35 = w35.issueCommand('player', { type: 'build', tx: 20, ty: 70 });
  check('P0-3空放置提示（placing未就绪点地图不再静默）', r35 === false && w35.messages.length > 0,
    `msgs=${w35.messages.map(m => m.text.slice(0, 18)).join('|')}`);
}
{
  // 30.8 P0-3 下单反馈：建筑进队列即告知放置流程
  const w36 = createSkirmish(484848);
  w36.credits.player = 9000;
  w36.messages.length = 0;
  const r36 = w36.issueCommand('player', { type: 'produce', item: 'power' });
  check('P0-3下单反馈（建筑进队列即告知放置流程）', r36 === true && w36.messages.some(m => m.text.includes('点击地图放置')),
    `msgs=${w36.messages.map(m => m.text.slice(0, 20)).join('|')}`);
}
{
  // 30.9 P1-7 低电明细：缺口数值 + 耗电大头
  const w37 = createSkirmish(494949);
  const { updatePower: up37 } = await import('../src/sim/economy.js');
  for (const b of [...w37.entities.values()].filter(e => e.kind === 'building' && e.side === 'player' && (w37.buildingDef(e).power || 0) > 0)) w37.entities.delete(b.id);
  w37.messages.length = 0;
  up37(w37);
  check('P1-7低电明细（缺口数值+耗电大头）', w37.messages.some(m => m.text.includes('缺口')),
    `msgs=${w37.messages.map(m => m.text.slice(0, 30)).join('|')}`);
}
{
  // 30.10 P2-8 生产建筑默认集结点：落成即朝敌方一侧 3 格
  const w38 = createSkirmish(505050);
  w38.sides.player.placing = 'factory';
  const yard38 = w38.buildingsOf('player').find(b => b.type === 'yard');
  let fsp38 = null;
  for (let r = 2; r <= 12 && !fsp38; r++) for (let dy = -r; dy <= r && !fsp38; dy++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
    if (w38.canPlace('player', 'factory', yard38.tx + dx, yard38.ty + dy)) { fsp38 = { tx: yard38.tx + dx, ty: yard38.ty + dy }; break; }
  }
  const ok38 = w38.issueCommand('player', { type: 'build', tx: fsp38.tx, ty: fsp38.ty });
  const fb38 = w38.buildingsOf('player').find(b => b.type === 'factory' && b.tx === fsp38.tx);
  check('P2-8生产建筑默认集结点（新兵直奔前线）', ok38 && !!fb38?.rally, `rally=${JSON.stringify(fb38?.rally)}`);
}
{
  // 30.11 P2-9 残血自动回修：<35% 非战斗载具自动返回修理厂
  const w39 = createSkirmish(515151);
  const yard39 = w39.buildingsOf('player').find(b => b.type === 'yard');
  let rsp39 = null;
  for (let r = 2; r <= 12 && !rsp39; r++) for (let dy = -r; dy <= r && !rsp39; dy++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
    if (w39.canPlace('player', 'repair', yard39.tx + dx, yard39.ty + dy)) { rsp39 = { tx: yard39.tx + dx, ty: yard39.ty + dy }; break; }
  }
  w39.addBuilding('player', 'repair', rsp39.tx, rsp39.ty);
  const t39 = w39.addUnit('player', 'cheetah', yard39.x + 1, yard39.y + 1);
  t39.hp = t39.maxHp * 0.3; t39.order = { type: 'idle' }; t39.targetId = null; t39.oq = [];
  w39.lastMineTick = { player: 999999, enemy: 999999 };
  w39.tickCount = 10079; // 下一 tick=10080，命中 %30 回修窗口
  w39.tick();
  check('P2-9残血自动回修（<35%非战斗回修理厂）', t39.autoRepair === true && t39.order?.type === 'move',
    `order=${t39.order?.type} auto=${t39.autoRepair}`);
}
{
  // 30.12 P2-11 塔防威胁提示：绝不透视未探索黑雾(fog===0)，仅对已侦察记忆中(fog===1)的敌塔群预警
  const w40 = createSkirmish(525252);
  for (const [tx, ty] of [[50, 50], [52, 50]]) w40.tiles[w40.idx(tx, ty)] = TT.GRASS;
  const lt40a = w40.addBuilding('enemy', 'laser', 50, 50);
  const lt40b = w40.addBuilding('enemy', 'laser', 52, 50);
  const atk40 = w40.addUnit('player', 'cheetah', 20.5, 60.5);
  w40.fog[w40.idx(Math.floor(lt40a.x), Math.floor(lt40a.y))] = 1;
  w40.fog[w40.idx(Math.floor(lt40b.x), Math.floor(lt40b.y))] = 1;
  w40.messages.length = 0;
  w40.issueCommand('player', { type: 'attackmove', ids: [atk40.id], x: 51, y: 50 });
  check('P2-11塔防威胁提示（已侦察迷雾塔防群预警）', w40.messages.some(m => m.text.includes('防御塔')),
    `msgs=${w40.messages.map(m => m.text.slice(0, 24)).join('|')}`);
}
{
  // 30.13 P1-6/P2-10 静态链路守卫：免刷新重开 + F1 手册接线不被误删
  const { readFileSync } = await import('node:fs');
  const mainJs = readFileSync('src/main.js', 'utf8');
  const uiBindingsJs = readFileSync('src/ui/hudBindings.js', 'utf8');
  const hotkeyJs = readFileSync('src/input/hotkeyRouter.js', 'utf8');
  const html = readFileSync('index.html', 'utf8');
  check('P1-6再来一局保留配置（免刷新重开链路）', mainJs.includes('__restartGame') && uiBindingsJs.includes('__restartGame'));
  check('P2-10游戏内帮助面板（F1手册接线）', html.includes('helpPanel') && hotkeyJs.includes('helpPanel'));
}

// —— 阶段31：轮43 矩阵扫荡回归（已抵达挂机 / 残部指示 / 歼灭自动索敌） ——
{
  // 31.1 已抵达 attackmove 转 idle：distGoal<1.5、无目标无路径 → 不再永远挂着 attackmove
  // （addUnit 落点被挡会吸附：下单后再把单位摆到目标 1 格内，保证前置条件精确成立）
  const w43 = createSkirmish(434343);
  const a43 = w43.addUnit('player', 'cheetah', 30.5, 60.5);
  a43.order = { type: 'attackmove', x: 31.0, y: 60.0 };
  a43.x = 30.6; a43.y = 60.2;
  a43.targetId = null; a43.path = null;
  w43.tick();
  check('轮43已抵达attackmove转idle（不再永久挂单）', a43.order?.type === 'idle', `order=${a43.order?.type}`);
}
{
  // 31.2 残部指示：敌方建筑全毁+剩1散兵 → 给玩家警报点+标定消息
  const w44 = createSkirmish(444344);
  for (const b of w44.buildingsOf('enemy')) w44.killEntity(b);
  for (const u of w44.unitsOf('enemy').slice(1)) w44.killEntity(u);
  const rem44 = w44.unitsOf('enemy');
  w44.tickCount = 149; // 下一 tick=150，命中 %150 窗口
  w44.messages.length = 0;
  w44.tick();
  check('轮43残部指示（建筑全毁标定最后敌人）', rem44.length === 1
    && w44.alerts.some(a => a.side === 'player') && w44.messages.some(m => m.text.includes('残部')),
    `rem=${rem44.length} alerts=${w44.alerts.length}`);
}
{
  // 31.3 歼灭自动索敌：敌方建筑全毁后 idle/attackmove 部队自动朝残敌接力
  const w45 = createSkirmish(454345);
  for (const b of w45.buildingsOf('enemy')) w45.killEntity(b);
  for (const u of w45.unitsOf('enemy').slice(1)) w45.killEntity(u);
  const foe45 = w45.unitsOf('enemy')[0];
  foe45.x = 80; foe45.y = 20;
  const mop45 = w45.addUnit('player', 'cheetah', 20.5, 60.5);
  mop45.order = { type: 'idle' }; mop45.targetId = null; mop45.path = null;
  w45.lastMineTick = { player: 999999, enemy: 999999 };
  w45.tickCount = 59; // 下一 tick=60，命中 %60 窗口
  w45.tick();
  check('轮43歼灭自动索敌（残敌方向接力推进）', mop45.order?.type === 'attackmove' && !!mop45.path,
    `order=${mop45.order?.type} path=${mop45.path ? mop45.path.length : mop45.path}`);
}

// —— 阶段32：轮44 运营矩阵回归（保护期选单 / 光棱费效 / 战时配给） ——
{
  // 32.1 开局保护期：graceMul 缩放 AI 首波缓冲（0=职业节奏/1=默认/1.6=从容）
  const { Commander: C44 } = await import('../src/sim/ai.js');
  const { DIFFS: D44 } = await import('../src/config.js');
  const wA = createSkirmish(111), wB = createSkirmish(111), wC = createSkirmish(111);
  const aiA = new C44(wA, 'enemy', 'normal', { graceMul: 0 });
  const aiB = new C44(wB, 'enemy', 'normal', { graceMul: 1 });
  const aiC = new C44(wC, 'enemy', 'normal', { graceMul: 1.6 });
  check('轮44开局保护期（首波缓冲按倍率缩放）', aiA.waveCd === 0
    && aiB.waveCd === D44.normal.waveCd0 && aiC.waveCd === Math.round(D44.normal.waveCd0 * 1.6),
    `cd=${aiA.waveCd}/${aiB.waveCd}/${aiC.waveCd}`);
}
{
  // 32.2 光棱费效比：$1200/420HP（修复前 $1800/360HP 无人问津）
  const { UNITS: U44 } = await import('../src/config.js');
  check('轮44光棱费效比（对标猎豹，链式为特色）', U44.prism.cost === 1200 && U44.prism.hp === 420,
    `cost=${U44.prism.cost} hp=${U44.prism.hp}`);
}
{
  // 32.3 战时配给：矿车全灭+无入账 → 每5s+$60；有矿车干活不触发
  const wD = createSkirmish(222);
  for (const u of wD.unitsOf('player').filter(u => u.type === 'harvester')) wD.killEntity(u);
  wD.lastMineTick = { player: 0, enemy: 0 };
  wD.tickCount = 20849; // 下一 tick=20850，命中 %150 窗口且 >2000、距上次入账超 1800
  const cD = wD.credits.player;
  wD.tick();
  check('轮44战时配给（矿车全灭保底不断粮）', wD.credits.player === cD + 60, `$${cD}->${Math.round(wD.credits.player)}`);
  const wE = createSkirmish(333);
  wE.lastMineTick = { player: 0, enemy: 0 };
  wE.tickCount = 20849;
  const cE = wE.credits.player;
  wE.tick();
  check('轮44战时配给不养挂机（有矿车不触发）', wE.credits.player === cE, `$${cE}->${Math.round(wE.credits.player)}`);
}

// —— 阶段33：轮45 新手保护套餐（easy trickle/骚扰/产能封顶） ——
{
  const { Commander: C45 } = await import('../src/sim/ai.js');
  const { DIFFS: D45 } = await import('../src/config.js');
  check('轮45简单trickle减半（新手容错）', D45.easy.trickle === 2, `trickle=${D45.easy.trickle}`);
  // 骚扰关闭：easy Commander 的 harassEconomy 直接返回（猎手不点名矿车）
  const wF = createSkirmish(454545);
  const aiF = new C45(wF, 'enemy', 'easy');
  const h1 = wF.addUnit('enemy', 'hunter', 40.5, 60.5);
  const h2 = wF.addUnit('enemy', 'hunter', 41.5, 60.5);
  h1.order = { type: 'idle' }; h2.order = { type: 'idle' };
  aiF.harassCd = 0;
  for (let i = 0; i < 16; i++) aiF.tick();
  check('轮45简单关闭经济骚扰（矿车不被猎手点名）', h1.order?.type === 'idle' && h2.order?.type === 'idle',
    `orders=${h1.order?.type}/${h2.order?.type}`);
  // 产能封顶：easy 序列走完后不再扩第二工厂（只补激光塔或 null）
  const wG = createSkirmish(464646);
  const aiG = new C45(wG, 'enemy', 'easy');
  aiG.bi = 999; // 序列走完
  wG.credits.enemy = 99999;
  const nb = aiG.nextBuilding();
  check('轮45简单产能封顶（不扩第二工厂）', nb !== 'factory' && nb !== 'barracks' && nb !== 'refinery', `next=${nb}`);
}

// —— 阶段35：轮47 泄洪机制（easy 首波后囤兵泄洪，不憋大招） ——
{
  const { Commander: C47 } = await import('../src/sim/ai.js');
  const { DIFFS: D47 } = await import('../src/config.js');
  check('轮47简单波次规模下调（3/6，不憋48头）', D47.easy.waveBase === 3 && D47.easy.maxWave === 6,
    `base=${D47.easy.waveBase} max=${D47.easy.maxWave}`);
  // 泄洪：首波后(waveNo>=1)+囤兵10+cd充足 → 发6人小波次并提前倒计时
  const wH = createSkirmish(474747);
  const aiH = new C47(wH, 'enemy', 'easy');
  aiH.waveNo = 1; aiH.waveCd = 5000;
  for (let i = 0; i < 12; i++) {
    const u = wH.addUnit('enemy', 'tyrant', 80 + (i % 4), 20 + Math.floor(i / 4));
    u.order = { type: 'idle' }; u.path = null;
  }
  aiH.launchWaves();
  const launched = wH.unitsOf('enemy').filter(u => u.order?.type === 'attackmove').length;
  check('轮47泄洪（首波后囤兵提前小波次）', launched === 6 && aiH.waveCd < 5000,
    `launched=${launched} cd=${aiH.waveCd}`);
  // 首波前不泄（建造期保护）
  const wI = createSkirmish(484848);
  const aiI = new C47(wI, 'enemy', 'easy');
  aiI.waveNo = 0; aiI.waveCd = 5000;
  for (let i = 0; i < 12; i++) {
    const u = wI.addUnit('enemy', 'tyrant', 80 + (i % 4), 20 + Math.floor(i / 4));
    u.order = { type: 'idle' }; u.path = null;
  }
  aiI.launchWaves();
  check('轮47首波前不泄洪（建造期保护）', wI.unitsOf('enemy').filter(u => u.order?.type === 'attackmove').length === 0,
    `launched=${wI.unitsOf('enemy').filter(u => u.order?.type === 'attackmove').length}`);
}

// —— 阶段36：轮48 困难AI科技线（预留/回退/攒钱三件套） ——
{
  const { Commander: C48 } = await import('../src/sim/ai.js');
  // 36.1 科技预留：没雷达+钱<2500 → 工厂停下新载具（初始基地无工厂，显式补）
  const wJ = createSkirmish(494948);
  const aiJ = new C48(wJ, 'enemy', 'hard');
  const eyJ = wJ.buildingsOf('enemy').find(b => b.type === 'yard');
  wJ.addBuilding('enemy', 'factory', eyJ.tx + 4, eyJ.ty);
  wJ.credits.enemy = 1000;
  const facJ = wJ.buildingsOf('enemy').find(b => b.type === 'factory');
  facJ.queue.length = 0;
  const q0 = facJ.queue.length;
  aiJ.produceArmy();
  check('轮48科技预留（没雷达钱少工厂停摆存钱）', facJ.queue.length === q0, `queue=${facJ.queue.length}`);
  // 36.2 下单失败回退：没钱下雷达 → bi 不消费
  const wK = createSkirmish(505048);
  const aiK = new C48(wK, 'enemy', 'hard');
  aiK.bi = 6; // 指向 radar
  wK.credits.enemy = 10;
  const biBefore = aiK.bi;
  aiK.macro();
  check('轮48下单失败回退（没钱不消费序列）', aiK.bi === biBefore, `bi=${biBefore}->${aiK.bi}`);
  // 36.3 终极攒钱：轮到 apoc 没钱 → savingUlt 置位、兵营同停（初始无工厂/雷达/核电，显式补）
  const wL = createSkirmish(515148);
  const aiL = new C48(wL, 'enemy', 'hard');
  const eyL = wL.buildingsOf('enemy').find(b => b.type === 'yard');
  wL.addBuilding('enemy', 'factory', eyL.tx + 4, eyL.ty);
  wL.addBuilding('enemy', 'radar', 70, 20);
  wL.addBuilding('enemy', 'npower', 70, 24);
  wL.credits.enemy = 500;
  const facL = wL.buildingsOf('enemy').find(b => b.type === 'factory');
  facL.queue.length = 0;
  // 把 armyCounter 指到 apoc（hard cycle: tyrant×3,hunter,tyrant,mlrs×2,apoc…→ index 7）
  aiL.armyCounter = 7;
  aiL.produceArmy();
  check('轮48终极攒钱（apoc没钱全线存钱）', aiL.savingUlt === 'apoc' && facL.queue.length === 0,
    `saving=${aiL.savingUlt} queue=${facL.queue.length}`);
}

// —— 阶段37：轮49 泰坦末端制导（终极决战费效扶正） ——
{
  // 37.1 制导解耦：homing 字段优先于 dtype（shell 也能追踪）
  const { WEAPONS: W49 } = await import('../src/config.js');
  check('轮49泰坦末端制导（shell追踪，dtype解耦）', W49.titanW.homing === true && W49.titanW.dtype === 'shell',
    `homing=${W49.titanW.homing} dtype=${W49.titanW.dtype}`);
  // 37.2 决战：泰坦 vs 天启（理论 TTK 426<500，泰坦应胜；修复前天启剩1081HP碾压）
  const wM = createSkirmish(525249);
  for (let ty = 48; ty <= 52; ty++) for (let tx = 28; tx <= 38; tx++)
    if (wM.inBounds(tx, ty)) { wM.tiles[wM.idx(tx, ty)] = TT.GRASS; wM.ore[wM.idx(tx, ty)] = 0; }
  const apocM = wM.addUnit('enemy', 'apoc', 30.5, 50.5);
  const titanM = wM.addUnit('player', 'titan', 36.5, 50.5);
  apocM.order = { type: 'attack', targetId: titanM.id }; apocM.targetId = titanM.id;
  titanM.order = { type: 'attack', targetId: apocM.id }; titanM.targetId = apocM.id;
  for (let i = 0; i < 1500 && !apocM.dead && !titanM.dead; i++) wM.tick();
  check('轮49终极决战（泰坦$3200胜天启$2800）', apocM.dead && !titanM.dead,
    `apoc=${apocM.dead ? 'dead' : Math.round(apocM.hp)} titan=${titanM.dead ? 'dead' : Math.round(titanM.hp)}`);
}

// —— 阶段38：轮53 AI 补充塔海封顶（与序列内口径一致） ——
{
  const { Commander: C53 } = await import('../src/sim/ai.js');
  // 序列走完+钱多+激光已有2座 → 不再补激光（此前无限，11分钟10+塔海）
  const wN = createSkirmish(535353);
  const aiN = new C53(wN, 'enemy', 'normal');
  const eyN = wN.buildingsOf('enemy').find(b => b.type === 'yard');
  wN.addBuilding('enemy', 'factory', eyN.tx + 4, eyN.ty);
  wN.addBuilding('enemy', 'barracks', eyN.tx - 3, eyN.ty);
  wN.addBuilding('enemy', 'refinery', eyN.tx, eyN.ty - 4);
  wN.addBuilding('enemy', 'factory', eyN.tx + 8, eyN.ty);
  wN.addBuilding('enemy', 'barracks', eyN.tx - 6, eyN.ty);
  wN.addBuilding('enemy', 'refinery', eyN.tx, eyN.ty - 8);
  wN.addBuilding('enemy', 'laser', 60, 60);
  wN.addBuilding('enemy', 'laser', 62, 60);
  aiN.bi = 999; // 序列走完
  wN.credits.enemy = 99999;
  const nbN = aiN.nextBuilding();
  check('轮53补充塔海封顶（激光2座不再补）', nbN !== 'laser', `next=${nbN}`);
}

// —— 阶段34：轮46 接线验证回归（选单互斥/读取隔离/DOM-CSS对齐） ——
{
  const { readFileSync } = await import('node:fs');
  const mainJs46 = readFileSync('src/main.js', 'utf8');
  const html46 = readFileSync('index.html', 'utf8');
  const css46 = readFileSync('css/style.css', 'utf8');
  // 46.1 难度互斥用 [data-diff] 精确定位，不误伤地图/玩法按钮（:not() 连带清除是选单丢失类 bug）
  check('轮46难度互斥精确定位（不误伤地图/玩法）', mainJs46.includes(".diff-btn[data-diff]")
    && !mainJs46.includes(".diff-btn:not(.fund-btn):not(.grace-btn)"));
  // 46.2 开局读取侧隔离：难度读取限定 [data-diff].active，不会读到保护期按钮
  check('轮46开局读取隔离（难度/保护期互不串扰）', mainJs46.includes(".diff-btn[data-diff].active")
    && mainJs46.includes(".grace-btn.active"));
  // 46.3 DOM-CSS 对齐：帮助面板与保护期按钮的 HTML/CSS/JS 三端齐备
  const ids46 = [...html46.matchAll(/id="([^"]+)"/g)].map(m => m[1]);
  check('轮46帮助面板三端对齐（HTML/CSS/JS）', ids46.includes('helpPanel')
    && css46.includes('.help-card') && mainJs46.includes('helpPanel') !== undefined);
  // Commander 构造函数 (world, side='enemy', diff='normal', opts={})：取第四形参 opts.graceMul
  const aiSrc46 = readFileSync('src/sim/ai.js', 'utf8');
  check('轮46保护期选单三端对齐（HTML/JS/Commander）', html46.includes('grace-btn')
    && mainJs46.includes('graceMul') && aiSrc46.includes('opts.graceMul') && aiSrc46.includes('this.graceMul'));
}

// —— 阶段39：真机渲染回归（无 GL 降级链 + surround 不受光） ——
{
  const { readFileSync } = await import('node:fs');
  const uiJs = readFileSync('src/ui/ui.js', 'utf8');
  const inputJs = readFileSync('src/input/input.js', 'utf8');
  const minimapJs = readFileSync('src/ui/minimap.js', 'utf8');
  const rendererJs = readFileSync('src/render/renderer.js', 'utf8');
  const terrainJs = readFileSync('src/render/terrain.js', 'utf8');
  // 真机 P0：Renderer 构造失败（null）时 UI/Input/Minimap 不得裸调 renderer 方法
  check('真机无GL降级（UI占位图标）', uiJs.includes('placeholderIcon') && uiJs.includes('this.renderer ?'));
  check('真机无GL降级（Input反投影判空）', inputJs.includes('if (!this.renderer) return { x: 0, y: 0 }'));
  check('真机无GL降级（Minimap视口框判空）', minimapJs.includes('if (renderer) {'));
  // M1：38 格 3D 地形外裙 + 世界迷雾渐暗替代旧版黑板虚空，杜绝无光黑边或反光灰蓝地板
  check('M1地形外裙压暗融合（无黑边/无反光灰蓝底）', terrainJs.includes('const pad = 38')
    && terrainJs.includes('outFade') && !rendererJs.includes('MeshStandardMaterial({ color: 0x1a2830'));
  // WebGL 缺失提示文案区分环境问题与脚本异常
  const mainJs = readFileSync('src/main.js', 'utf8');
  check('真机WebGL提示文案区分环境/异常', mainJs.includes('/webgl/i') && mainJs.includes('无 GPU 加速'));
}

// —— 阶段40：触控最小可用链路（点选/框选/长按命令/双指缩放） ——
{
  const { readFileSync } = await import('node:fs');
  const inputJs40 = readFileSync('src/input/input.js', 'utf8');
  const touchJs40 = readFileSync('src/input/touchController.js', 'utf8');
  const css40 = readFileSync('css/style.css', 'utf8');
  check('触控事件接线（start/move/end/cancel）',
    inputJs40.includes("addEventListener('touchstart'") && inputJs40.includes("addEventListener('touchmove'")
    && inputJs40.includes("addEventListener('touchend'") && inputJs40.includes("addEventListener('touchcancel'"));
  check('触控长按=右键命令（长按触发战术下令）',
    (touchJs40.includes('longTimer') && touchJs40.includes('rightCommand(')));
  const { Input } = await import('../src/input/input.js');
  const { Renderer } = await import('../src/render/renderer.js');
  const { PerspectiveCamera, Raycaster, Object3D } = await import('../vendor/three.module.min.js');
  const cam = { x: 48, y: 48, dist: 24, yaw: 0.45 };
  const renderer = Object.assign(Object.create(Renderer.prototype), {
    cam, vw: 600, vh: 400, cam3: new PerspectiveCamera(45, 1.5, .1, 400), ray: new Raycaster(),
    sun: new Object3D(), sunTarget: new Object3D(), fill: new Object3D(), sky: new Object3D(), trauma: 0, frameDt: 0,
  });
  const input = Object.assign(Object.create(Input.prototype), {
    cam, renderer, world: { w: 96, h: 96 }, game: {}, mouse: {}, selboxEl: { style: {} },
    cv: { getBoundingClientRect: () => ({ left: 12, top: 44 }) }, sound: { unlock() {} },
  });
  const gesture = (x, y, radius) => ({ preventDefault() {}, touches: [-radius, radius].map(dx =>
    ({ clientX: x + 12 + dx, clientY: y + 44 })) });
  const ground = (x, y) => {
    renderer.updateCamera(); renderer.cam3.updateMatrixWorld();
    return input.s2t(x, y);
  };
  const start = ground(250, 160);
  input.onTouchStart(gesture(250, 160, 50));
  input.onTouchMove(gesture(270, 180, 75));
  ground(270, 180);
  input.onTouchMove(gesture(310, 210, 100));
  const end = ground(310, 210);
  input.onTouchEnd({ type: 'touchend', preventDefault() {}, changedTouches: [] });
  check('触控双指缩放+拖屏', cam.dist === 12 && input.game.userCam && !input.pinch
    && Math.hypot(start.x - end.x, start.y - end.y) < 1e-6);
  check('触控监听可销毁（防重开泄漏）', inputJs40.includes("removeEventListener('touchstart'"));
  check('触控画布禁浏览器手势冲突', css40.includes('#game') && css40.includes('touch-action: none'));
  check('窄屏适配（侧栏收窄/小地图缩小）', css40.includes('@media (max-width: 900px)') && css40.includes('#minimap'));
}

console.log(`\n${failures === 0 ? '全部通过 ✔' : failures + ' 项失败 ✘'}`);
process.exit(failures === 0 ? 0 : 1);
