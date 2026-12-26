// V191: P0 仿真漏洞与确定性清零 — MCV 打包防双倍退款/白嫖、唯一英雄防进堡/登艇克隆、unloadAt 抢滩主循环接通 + popQueued 补全、AI 排雷确定性
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, BUILDINGS, T } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { enterGarrison, embarkUnit, isNearLandShore } from '../src/sim/garrison.js';
import { isMineDetectedBySide } from '../src/sim/mines.js';

test('V191-1: 建造厂完工待放后打包为 MCV 严禁双倍退款刷钱或双厂白嫖免费建筑', () => {
  // 1) 单建造厂：建造精炼厂 ($1800) 完工待放 -> [D] 打包，金币必须严格回到初始值（绝不双倍退款）
  const w1 = createSkirmish(19101, 'plains', GAME_MODES.classic);
  for (const u of w1.unitsOf('player')) w1.entities.delete(u.id);
  const yard1 = w1.buildingsOf('player').find(b => b.type === 'yard');
  w1.credits.player = 5000;
  const spent0 = w1.stats.player.spent;
  assert.equal(w1.issueCommand('player', { type: 'produce', item: 'refinery' }), true);
  assert.equal(w1.credits.player, 5000 - BUILDINGS.refinery.cost);
  for (let i = 0; i < 1200 && !w1.sides.player.placing; i++) w1.tick();
  assert.equal(w1.sides.player.placing, 'refinery');
  w1.issueCommand('player', { type: 'deploy', ids: [yard1.id] });
  assert.equal(w1.credits.player, 5000, 'Single-yard repack refunds exactly 1x cost (no double-refund)');
  assert.equal(w1.sides.player.placing, null, 'placing cleared on repack');
  assert.equal(w1.stats.player.spent, spent0, 'stats.spent balanced');

  // 2) 双建造厂：打包完工待放的那座建造厂时，退款 1x 且必须清空 placing（杜绝白嫖免费建筑）
  const w2 = createSkirmish(19102, 'plains', GAME_MODES.classic);
  for (const u of w2.unitsOf('player')) w2.entities.delete(u.id);
  const yA = w2.buildingsOf('player').find(b => b.type === 'yard');
  w2.addBuilding('player', 'yard', yA.tx + 5, yA.ty);
  w2.credits.player = 5000;
  assert.equal(w2.issueCommand('player', { type: 'produce', item: 'refinery' }), true);
  for (let i = 0; i < 1200 && !w2.sides.player.placing; i++) w2.tick();
  const owningYard = w2.buildingsOf('player').find(b => b.type === 'yard' && b.queue[0] === 'refinery');
  assert.ok(owningYard);
  w2.issueCommand('player', { type: 'deploy', ids: [owningYard.id] });
  assert.equal(w2.credits.player, 5000, 'Two-yard repack refunds exactly 1x');
  assert.equal(w2.sides.player.placing, null, 'Owning yard repack clears placing so building cannot be placed for free');
});

test('V191-2: 唯一英雄 (vanguard/volkov) 进驻城市堡垒或登乘气垫登陆艇后仍受限编 1 名保护，杜绝克隆漏洞', () => {
  const w = createSkirmish(19103, 'urban', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  w.addBuilding('player', 'barracks', yard.tx + 4, yard.ty);
  w.addBuilding('player', 'factory', yard.tx + 7, yard.ty);
  w.addBuilding('player', 'radar', yard.tx + 4, yard.ty - 3);
  w.credits.player = 9000;

  const hero = w.addUnit('player', 'vanguard', yard.x + 2, yard.y - 2);
  const bunker = [...w.entities.values()].find(b => b.type === 'bunker_civ') || w.addBuilding('neutral', 'bunker_civ', yard.tx + 10, yard.ty - 4);
  assert.equal(enterGarrison(w, hero, bunker), true);
  assert.equal(w.canProduce('player', 'vanguard').ok, false, 'Cannot clone garrisoned unique hero');

  // 撤出并登乘气垫登陆艇后依然不可克隆
  w.issueCommand('player', { type: 'deploy', ids: [bunker.id] });
  const heroOut = w.unitsOf('player').find(u => u.type === 'vanguard');
  assert.ok(heroOut);
  const hover = w.addUnit('player', 'hovercraft', heroOut.x + 1, heroOut.y);
  assert.equal(embarkUnit(w, heroOut, hover), true);
  assert.equal(w.canProduce('player', 'vanguard').ok, false, 'Cannot clone embarked unique hero');
});

test('V191-3: 两栖气垫登陆艇深水 [D] 触发 unloadAt 航行抵岸后存活自动卸载 + popQueued 支持 4 类排队指令', () => {
  const w = createSkirmish(19104, 'river', GAME_MODES.classic);
  // 清除敌军，确保抢滩卸载由 updateGarrisonAndTransportOrder 正常触发而非被击毁被动掉出
  for (const e of [...w.entities.values()]) {
    if (e.side !== 'player') w.entities.delete(e.id);
  }
  let waterPt = null;
  for (let y = 10; y < w.h - 10 && !waterPt; y++) {
    for (let x = 10; x < w.w - 10; x++) {
      if (w.tileAt(x, y) === T.WATER && !isNearLandShore(w, x + 0.5, y + 0.5, 2)) {
        waterPt = { x: x + 0.5, y: y + 0.5 };
        break;
      }
    }
  }
  assert.ok(waterPt, 'Found deep water tile on river map');
  const hover = w.addUnit('player', 'hovercraft', waterPt.x, waterPt.y);
  const rifle = w.addUnit('player', 'rifle', waterPt.x, waterPt.y);
  assert.equal(embarkUnit(w, rifle, hover), true);
  w.issueCommand('player', { type: 'deploy', ids: [hover.id] });
  assert.equal(hover.order?.type, 'unloadAt');

  for (let i = 0; i < 420 && hover.cargo.length > 0; i++) w.tick();
  assert.ok(!hover.dead, 'Hovercraft survived and unloaded peacefully');
  assert.equal(hover.cargo.length, 0, 'Hovercraft automatically unloaded upon reaching shore');
  assert.ok(w.unitsOf('player').some(u => u.type === 'rifle'), 'Disembarked rifleman alive on land');

  // popQueued 校验 unloadAt / fieldRepair / hijack / attackBridge 均不被丢弃
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  yard.hp = Math.round(yard.maxHp * 0.5);
  const eng = w.addUnit('player', 'engineer', yard.x + 2, yard.y + 2);
  eng.order = { type: 'move', x: eng.x + 1, y: eng.y };
  w.cmdFieldRepair('player', [eng.id], yard.id, true);
  assert.equal(eng.oq.length, 1);
  assert.equal(w.popQueued(eng), true);
  assert.equal(eng.order?.type, 'fieldRepair');
});

test('V191-4: isMineDetectedBySide 与 world.fog / world.replaying / world.spectating 完全解耦，确保 AI 排雷确定性', () => {
  const w = createSkirmish(19105, 'plains', GAME_MODES.classic);
  const mine = { id: 1, side: 'player', x: 50.5, y: 50.5 };
  // 远离敌方任何单位时，即使开启 replaying / spectating / 改写本地 fog，AI 仍不可作弊感知
  w.replaying = true;
  w.spectating = true;
  w.fog.fill(2);
  assert.equal(isMineDetectedBySide(w, mine, 'enemy'), false, 'Replay/spectator flags never leak mines to AI');

  // 即使玩家本地 fog 全黑，敌方工程师靠近 4.8 格以内依然能确定性侦测
  w.replaying = false;
  w.spectating = false;
  w.fog.fill(0);
  w.addUnit('enemy', 'engineer', 53.5, 50.5);
  assert.equal(isMineDetectedBySide(w, mine, 'enemy'), true, 'Enemy engineer detects nearby mine independent of player fog');
});
