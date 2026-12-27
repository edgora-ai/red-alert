// 多场景端到端回归与压测套件（取代旧版单一猎豹坦克 57 行脚本）：
// 1) 经典标准完整对局：经济 → 防御 → 科技 → 推进自然终局
// 2) 河流综合兵种与工程兵/堡垒/英雄/超武/引擎注册表联调场景
// 3) 80 单位重型混战：确定性哈希校验 + 单帧仿真耗时门禁 + L2 同屏视觉预算器实测

import assert from 'node:assert/strict';
import { createSkirmish } from '../src/sim/world.js';
import { createMatch } from '../src/sim/match.js';
import { Commander } from '../src/sim/ai.js';
import { presetSeats } from '../src/sim/roster.js';
import { computeWorldHash } from '../src/sim/lockstep.js';
import { collapseBridge, repairBridge } from '../src/sim/terrainOps.js';
import { castHeroSkill } from '../src/sim/powers.js';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createOperations } from './operations.mjs';
import { RED_ALERT_INDICATOR_REGISTRY } from '../src/data/indicatorSpecs.js';
import { RED_ALERT_TETHER_REGISTRY } from '../src/data/tetherProviders.js';
import { RED_ALERT_ALERT_REGISTRY } from '../src/data/alertRules.js';
import { isHarvester, isCommandHub, isVehicleProducer } from '../src/data/entityTraits.js';

// ============================================================
// 场景 1：经典标准全自动完整对局（必须自然终局，停摆重发 <= 3）
// ============================================================
{
  const world = createSkirmish(42, 'standard');
  const ai = new Commander(world, 'enemy', 'normal');
  const { produce } = createOperations(world, ai);

  const log = [];
  for (const b of ['power', 'barracks', 'factory', 'refinery', 'radar', 'laser', 'npower']) {
    const ok = produce(b);
    log.push(`${b}:${ok ? 'ok' : 'FAIL'}`);
    if (!ok) { console.log('E2E S1 BUILD FAIL at', b, 'tick=' + world.tickCount); process.exit(1); }
  }
  if (!produce('ap')) { console.log('E2E S1 RESEARCH FAIL at ap', 'tick=' + world.tickCount); process.exit(1); }
  log.push('ap:ok');

  let waves = 0, reissues = 0;
  const fac = () => world.buildingsOf('player').find(b => isVehicleProducer(b));
  for (let i = 0; i < 8; i++) world.issueCommand('player', { type: 'produce', item: 'cheetah' });
  let lastKills = world.stats.player.kills, lastProgress = world.tickCount;
  for (let t = 0; t < 60000 && !world.winner; t++) {
    world.tick(); ai.tick(); world.events.length = 0;
    if (t % 300 === 0) {
      const army = world.unitsOf('player').filter(u => u.weapon && !isHarvester(u) && u.order?.type !== 'attackmove');
      if (army.length >= 6) {
        const ey = world.buildingsOf('enemy').find(b => isCommandHub(b)) || world.buildingsOf('enemy')[0];
        if (ey) { world.issueCommand('player', { type: 'attackmove', ids: army.map(u => u.id), x: ey.x, y: ey.y }); waves++; }
      }
      if (fac() && fac().queue.length < 2) world.issueCommand('player', { type: 'produce', item: 'cheetah' });
      if (world.stats.player.kills !== lastKills) { lastProgress = world.tickCount; lastKills = world.stats.player.kills; }
      if (world.tickCount - lastProgress >= 300 * TICK_RATE) {
        const stalled = world.unitsOf('player').filter(u => u.order?.type === 'attackmove' && !u.path && !u.targetId);
        if (stalled.length) {
          const ey = world.buildingsOf('enemy')[0];
          if (ey) { world.issueCommand('player', { type: 'attackmove', ids: stalled.map(u => u.id), x: ey.x, y: ey.y }); }
          reissues++;
        }
        lastProgress = world.tickCount;
      }
    }
  }
  const mm = String(Math.floor(world.tickCount / 30 / 60)).padStart(2, '0');
  const ss = String(Math.floor(world.tickCount / 30) % 60).padStart(2, '0');
  console.log(`[S1 Standard] build=${log.join(' ')} winner=${world.winner} time=${mm}:${ss} kills=${world.stats.player.kills}/${world.stats.player.lost} mined=${world.stats.player.mined} waves=${waves} reissues=${reissues}`);
  assert.ok(world.winner, 'S1 must reach natural victory/defeat');
  assert.ok(reissues <= 3, `S1 stalled too many times (${reissues})`);
}

// ============================================================
// 场景 2：河流地图综合系统联调（桥梁毁修 + 工程兵 + 英雄大招 + 超武 + L2/L3 注册表）
// ============================================================
{
  const { world: w } = createMatch({ seed: 301, map: 'river', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const br = w.bridges?.find(b => b.destructible);
  assert.ok(br, 'S2 river map must have destructible bridge');
  assert.equal(collapseBridge(w, br, null), true);
  assert.equal(br.broken, true);
  assert.equal(repairBridge(w, br, 'player', null), true);
  assert.equal(br.broken, false);

  const yard = w.buildingsOf('player').find(b => isCommandHub(b));
  assert.ok(yard, 'S2 player command hub exists');

  // Spawn Vanguard hero, Prism Towers, Repair Bay, damaged tank & trigger hero ult + superweapon ready alert
  const hero = w.addUnit('player', 'vanguard', yard.x + 4, yard.y + 2);
  const foe = w.addUnit('enemy', 'tyrant', yard.x + 6.5, yard.y + 2);
  w.addBuilding('player', 'prism_tower', yard.tx + 4, yard.ty);
  w.addBuilding('player', 'prism_tower', yard.tx + 7, yard.ty);
  const rep = w.addBuilding('player', 'repair', yard.tx + 4, yard.ty + 4);
  const hurt = w.addUnit('player', 'cheetah', rep.x + 1.2, rep.y);
  hurt.hp = Math.round(hurt.maxHp * 0.45);
  w.power.player.low = false;
  w.upgrades.player.owned.add('super');
  w.superCd.player = 0;
  w.updateFog();

  // Verify L2 TetherBeamRegistry collects prism relay + repair beam
  const tethers = RED_ALERT_TETHER_REGISTRY.collect(w, { selection: new Set([hero.id]) });
  assert.ok(tethers.some(t => t.kind === 'prismRelay'), 'S2 prismRelay tether collected');
  assert.ok(tethers.some(t => t.kind === 'repairTether'), 'S2 repairTether collected');

  // Verify L2 AlertRegistry fires superReady
  const alerts = RED_ALERT_ALERT_REGISTRY.evaluate(w, { en: true });
  assert.ok(alerts.some(a => a.kind === 'superReady'), 'S2 superReady alert triggered');

  // Cast Vanguard Hero Ult and verify foe takes real damage
  const foeHpBefore = foe.hp;
  castHeroSkill(w, 'player', [hero.id]);
  assert.ok(foe.hp < foeHpBefore, 'S2 Vanguard Prism Nova damages enemy');

  console.log(`[S2 River Combined] bridgeRebuild=ok tethers=${tethers.length} alerts=${alerts.map(a => a.kind).join(',')} heroUltDmg=${Math.round(foeHpBefore - foe.hp)}`);
}

// ============================================================
// 场景 3：80 单位重型混战压测（确定性哈希 + 仿真耗时 + L2 视觉预算器防圣诞树）
// ============================================================
function runHeavyClash(seed) {
  const { world: w } = createMatch({ seed, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'hard', false) });
  const blueTypes = ['cheetah', 'prism', 'aurora', 'hunter', 'rifle', 'rocket', 'flamer', 'reaper'];
  const redTypes = ['tyrant', 'apoc', 'hunter', 'rifle', 'rocket', 'tesla_trooper', 'terror_drone', 'kirov'];
  for (let i = 0; i < 40; i++) {
    const row = Math.floor(i / 8), col = i % 8;
    const bu = w.addUnit('player', blueTypes[i % blueTypes.length], 36 + col * 1.3, 42 + row * 1.4);
    bu.overclock = 500;
    const ru = w.addUnit('enemy', redTypes[i % redTypes.length], 50 + col * 1.3, 42 + row * 1.4);
    ru.overclock = 500;
  }
  const blueIds = w.unitsOf('player').filter(u => u.weapon && !isHarvester(u)).map(u => u.id);
  const redIds = w.unitsOf('enemy').filter(u => u.weapon && !isHarvester(u)).map(u => u.id);
  w.issueCommand('player', { type: 'attackmove', ids: blueIds, x: 54, y: 45 });
  w.issueCommand('enemy', { type: 'attackmove', ids: redIds, x: 40, y: 45 });

  const t0 = performance.now();
  const TICKS = 360; // 12 seconds of intense 80-unit pitched combat
  let peakIndActive = 0, peakIndApproved = 0;
  for (let t = 0; t < TICKS && !w.winner; t++) {
    w.tick();
    w.events.length = 0;
    if (t === 60) {
      w.updateFog();
      const midFrame = RED_ALERT_INDICATOR_REGISTRY.evaluateFrame(w, w.entities.values(), {
        selection: new Set(blueIds.slice(0, 3)),
        focusX: 46,
        focusY: 45,
      });
      peakIndActive = midFrame.totalActive;
      peakIndApproved = midFrame.totalApproved;
    }
  }
  const elapsedMs = performance.now() - t0;

  // Validate zero NaN across every live entity
  for (const e of w.entities.values()) {
    assert.ok(Number.isFinite(e.x) && Number.isFinite(e.y) && Number.isFinite(e.hp), `NaN entity state id=${e.id}`);
  }

  return {
    hash: computeWorldHash(w),
    elapsedMs,
    msPerTick: elapsedMs / TICKS,
    kills: (w.stats.player.kills || 0) + (w.stats.enemy.kills || 0),
    indActive: peakIndActive,
    indApproved: peakIndApproved,
  };
}

{
  const runA = runHeavyClash(999);
  const runB = runHeavyClash(999);
  assert.equal(runA.hash, runB.hash, 'S3 80-unit heavy combat must be 100% deterministic');
  assert.ok(runA.kills > 5, `S3 expected active combat kills, got ${runA.kills}`);
  assert.ok(runA.msPerTick < 8.0, `S3 sim tick too slow: ${runA.msPerTick.toFixed(2)}ms/tick`);
  assert.ok(runA.indActive >= 20, `S3 expected heavy indicator load, got ${runA.indActive}`);
  assert.ok(runA.indApproved < runA.indActive, `S3 visual budget must cap indicator soup (${runA.indApproved}/${runA.indActive})`);
  console.log(`[S3 80-Unit Stress] deterministicHash=${runA.hash} kills=${runA.kills} sim=${runA.msPerTick.toFixed(2)}ms/tick visualBudget=${runA.indApproved}/${runA.indActive}`);
}

console.log('E2E PASS: 多场景综合回归与 80 单位压测全部通过 ✔');
